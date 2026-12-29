use crate::collection::{tracks, ACCES, FOLDERS};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    process::Command,
};

type Resultat<T> = Result<T, String>;
const SYNC: &str = "Synchronise d’abord main avec GitHub, puis vérifie les changements.";

#[derive(Serialize)]
pub struct Preview {
    repo: String,
    revision: String,
    changes: Vec<Change>,
    #[serde(skip)]
    paths: Vec<String>,
}

#[derive(Serialize)]
struct Change {
    label: &'static str,
    title: String,
}

fn git(root: &Path) -> Command {
    let mut cmd = Command::new("git");
    cmd.current_dir(root)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_LITERAL_PATHSPECS", "1")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env(
            "GIT_SSH_COMMAND",
            "ssh -o BatchMode=yes -o ConnectTimeout=12",
        )
        .args(["-c", "http.lowSpeedLimit=1", "-c", "http.lowSpeedTime=30"]);
    cmd
}

fn run(cmd: &mut Command, message: &str) -> Resultat<String> {
    let out = cmd
        .output()
        .map_err(|_| "Impossible de lancer Git. Vérifie son installation.")?;
    if !out.status.success() {
        return Err(message.into());
    }
    String::from_utf8(out.stdout)
        .map(|s| s.trim_end_matches('\n').to_owned())
        .map_err(|_| "Nom de fichier Git illisible.".into())
}

fn read(root: &Path, args: &[&str]) -> Resultat<String> {
    run(
        git(root).args(args),
        "Impossible de lire le dépôt Git du projet.",
    )
}

fn github(url: &str) -> Resultat<String> {
    #[cfg(test)]
    if Path::new(url).is_absolute() {
        return Ok(url.to_owned());
    }
    let slug = [
        "https://github.com/",
        "git@github.com:",
        "ssh://git@github.com/",
    ]
    .iter()
    .find_map(|prefix| url.strip_prefix(prefix))
    .unwrap_or("")
    .trim_end_matches('/')
    .trim_end_matches(".git");
    if slug.split('/').count() != 2
        || !slug.split('/').all(|part| {
            !part.is_empty()
                && !part.starts_with('.')
                && part
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
        })
    {
        return Err("Configure une seule destination GitHub pour origin.".into());
    }
    Ok(slug.into())
}

fn destination(root: &Path) -> Resultat<String> {
    let url = read(root, &["remote", "get-url", "--push", "--all", "origin"])?;
    if url != read(root, &["remote", "get-url", "origin"])? {
        return Err("Les adresses de lecture et de publication d’origin diffèrent.".into());
    }
    github(&url)
}

fn allowed(path: &str) -> bool {
    if path == "grille.json" {
        return true;
    }
    matches!(path.split('/').collect::<Vec<_>>().as_slice(),
        ["tracks",family,folder,"metadata.json" | "track.mid" | "score.musicxml"]
        if FOLDERS.iter().any(|(_,f)| f==family) && !folder.starts_with('.') && !folder.is_empty())
}

fn changed_paths(root: &Path) -> Resultat<Vec<String>> {
    let status = read(
        root,
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--no-renames",
            "-uall",
            "--",
            "tracks",
            "grille.json",
        ],
    )?;
    let mut paths = Vec::new();
    for entry in status.split_terminator('\0') {
        let path = &entry[3..];
        if !allowed(path) {
            continue;
        }
        if !matches!(&entry[..2], "??" | " M" | " D" | "M " | "A " | "D ") {
            return Err("Résous les conflits ou les modifications partiellement indexées avant publication.".into());
        }
        let file = root.join(path);
        if file
            .ancestors()
            .take_while(|p| *p != root)
            .any(Path::is_symlink)
            || (file.exists() && !file.is_file())
        {
            return Err(format!("Fichier de bibliothèque invalide — {path}"));
        }
        paths.push(path.to_owned());
    }
    Ok(paths)
}

// An isolated index keeps staged code out of the preview and the published tree.
fn snapshot(root: &Path, head: &str, paths: &[String]) -> Resultat<String> {
    let dir = PathBuf::from(read(root, &["rev-parse", "--absolute-git-dir"])?)
        .join(format!("boogie-preview-{}", std::process::id()));
    fs::create_dir(&dir).map_err(|_| "Une autre publication est en cours.")?;
    let index = dir.join("index");
    let result = (|| {
        let error = "Impossible de préparer les fichiers musicaux.";
        run(
            git(root)
                .env("GIT_INDEX_FILE", &index)
                .args(["read-tree", head]),
            error,
        )?;
        for chunk in paths.chunks(128) {
            run(
                git(root)
                    .env("GIT_INDEX_FILE", &index)
                    .args(["add", "-A", "--"])
                    .args(chunk),
                error,
            )?;
        }
        run(
            git(root).env("GIT_INDEX_FILE", &index).arg("write-tree"),
            error,
        )
    })();
    let _ = fs::remove_dir_all(dir);
    result
}

#[derive(Deserialize)]
struct Metadata {
    id: String,
    nom: String,
    #[serde(default)]
    favorite: bool,
    #[serde(skip)]
    folder: String,
}

fn titles(
    root: &Path,
    tree: &str,
    folders: &BTreeSet<&str>,
) -> Resultat<BTreeMap<String, Metadata>> {
    let files = read(
        root,
        &["ls-tree", "-r", "--name-only", "-z", tree, "--", "tracks"],
    )?;
    let files: BTreeSet<_> = files.split_terminator('\0').collect();
    let mut titles = BTreeMap::new();
    for folder in folders {
        let meta = format!("{folder}/metadata.json");
        if !files.contains(meta.as_str()) {
            if ["track.mid", "score.musicxml"]
                .iter()
                .any(|name| files.contains(format!("{folder}/{name}").as_str()))
            {
                return Err(format!("Métadonnées manquantes dans {folder}."));
            }
            continue;
        }
        let text = read(root, &["show", &format!("{tree}:{meta}")])?;
        let mut m: Metadata =
            serde_json::from_str(&text).map_err(|_| format!("Fichier illisible — {meta}"))?;
        m.folder = folder.to_string();
        if m.nom.trim().is_empty() || titles.insert(m.id.clone(), m).is_some() {
            return Err("Titre manquant ou identifiant en double.".into());
        }
    }
    Ok(titles)
}

fn preview(root: &Path) -> Resultat<Preview> {
    if !root.join(".git").exists() || read(root, &["branch", "--show-current"])? != "main" {
        return Err("Ouvre la branche main du projet pour publier.".into());
    }
    let git_dir = PathBuf::from(read(root, &["rev-parse", "--absolute-git-dir"])?);
    if [
        "MERGE_HEAD",
        "CHERRY_PICK_HEAD",
        "REVERT_HEAD",
        "rebase-apply",
        "rebase-merge",
        "sequencer",
    ]
    .iter()
    .any(|name| git_dir.join(name).exists())
        || !read(root, &["ls-files", "-u"])?.is_empty()
    {
        return Err("Termine l’opération Git en cours avant de publier.".into());
    }
    let repo = destination(root)?;
    let head = read(root, &["rev-parse", "HEAD"])?;
    if read(root, &["rev-parse", "refs/remotes/origin/main"])? != head {
        return Err(SYNC.into());
    }
    let paths = changed_paths(root)?;
    let mut changes = Vec::new();
    if paths.is_empty() {
        return Ok(Preview {
            repo,
            revision: head,
            changes,
            paths,
        });
    }
    let tree = snapshot(root, &head, &paths)?;
    let diff = read(
        root,
        &["diff", "--name-only", "--no-renames", "-z", &head, &tree],
    )?;
    if diff.split_terminator('\0').collect::<BTreeSet<_>>()
        != paths.iter().map(String::as_str).collect()
    {
        return Err("Les fichiers ont changé pendant la préparation. Réessaie.".into());
    }
    let folders = paths
        .iter()
        .filter_map(|path| path.rsplit_once('/').map(|(dir, _)| dir))
        .collect();
    let mut before = titles(root, &head, &folders)?;
    let after = titles(root, &tree, &folders)?;
    for (id, track) in after {
        let old = before.remove(&id);
        let title = track.nom;
        let favorite_changed = old.as_ref().is_some_and(|m| m.favorite) != track.favorite;
        if let Some(previous) = old {
            if previous.nom != title {
                changes.push(Change {
                    label: "Renommage",
                    title: format!("{} → {title}", previous.nom),
                });
            } else if !favorite_changed
                || previous.folder != track.folder
                || ["track.mid", "score.musicxml"]
                    .iter()
                    .any(|name| paths.contains(&format!("{}/{name}", track.folder)))
            {
                changes.push(Change {
                    label: "Modification",
                    title: title.clone(),
                });
            }
        } else {
            changes.push(Change {
                label: "Ajout",
                title: title.clone(),
            });
        }
        if favorite_changed {
            changes.push(Change {
                label: if track.favorite {
                    "Favori +"
                } else {
                    "Favori −"
                },
                title,
            });
        }
    }
    for track in before.into_values() {
        changes.push(Change {
            label: "Suppression",
            title: track.nom,
        });
    }
    if paths.iter().any(|p| p == "grille.json") {
        let grid = read(root, &["show", &format!("{tree}:grille.json")])?;
        serde_json::from_str::<[String; 12]>(&grid).map_err(|_| "Grille de blues invalide.")?;
        changes.push(Change {
            label: "Modification",
            title: "Grille de blues".into(),
        });
    }
    Ok(Preview {
        repo,
        revision: format!("{head}:{tree}"),
        changes,
        paths,
    })
}

fn publish(root: &Path, repo: &str, revision: &str) -> Resultat<String> {
    let current = preview(root)?;
    if current.repo != repo || current.revision != revision || current.changes.is_empty() {
        return Err(
            "La bibliothèque a changé. Vérifie à nouveau la liste avant de publier.".into(),
        );
    }
    let (head, tree) = current.revision.split_once(':').ok_or(SYNC)?;
    let index = || {
        read(
            root,
            &["ls-files", "--stage", "-z", "--", "tracks", "grille.json"],
        )
    };
    let staged = index()?;
    let remote = run(
        git(root).args(["ls-remote", "--refs", "origin", "refs/heads/main"]),
        "GitHub est inaccessible. Vérifie ta connexion et ton accès au dépôt.",
    )?;
    if remote.split_whitespace().next() != Some(head) {
        return Err(SYNC.into());
    }
    let commit = run(
        git(root).args([
            "commit-tree",
            tree,
            "-p",
            head,
            "-m",
            "Update music library",
        ]),
        "Impossible de créer le commit. Vérifie ton nom et ton adresse dans Git.",
    )?;
    // Push the approved object, never the current branch or the user's index.
    run(
        git(root).args([
            "push",
            "--no-follow-tags",
            "--recurse-submodules=no",
            "origin",
            &format!("{commit}:refs/heads/main"),
        ]),
        "Envoi refusé. Vérifie tes droits GitHub et la synchronisation de main.",
    )?;
    let sync = "Envoyé à GitHub. Vérifie l’état du dépôt local avant de continuer.";
    if read(root, &["branch", "--show-current"])? != "main" || index()? != staged {
        return Err(sync.into());
    }
    run(
        git(root).args([
            "update-ref",
            "-m",
            "Publish music library",
            "refs/heads/main",
            &commit,
            head,
        ]),
        sync,
    )?;
    for chunk in current.paths.chunks(128) {
        run(
            git(root).args(["reset", "-q", &commit, "--"]).args(chunk),
            sync,
        )?;
    }
    Ok(commit)
}

async fn with_project<T: Send + 'static>(
    app: tauri::AppHandle,
    task: impl FnOnce(&Path) -> Resultat<T> + Send + 'static,
) -> Resultat<T> {
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = ACCES.lock().map_err(|_| "Bibliothèque indisponible.")?;
        let path = tracks(&app)?;
        task(path.parent().ok_or("Projet introuvable.")?)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn publication_preview(app: tauri::AppHandle) -> Resultat<Preview> {
    with_project(app, preview).await
}

#[tauri::command]
pub async fn publish_library(
    app: tauri::AppHandle,
    repo: String,
    revision: String,
) -> Resultat<String> {
    with_project(app, move |root| publish(root, &repo, &revision)).await
}

// The public workflow result distinguishes a successful push from a live site.
#[tauri::command]
pub async fn pages_status(app: tauri::AppHandle, commit: String) -> Resultat<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = tracks(&app)?;
        let root = path.parent().ok_or("Projet introuvable.")?;
        let repo = destination(root)?;
        if commit != read(root, &["rev-parse", "HEAD"])? {
            return Err(SYNC.into());
        }
        let endpoint =
            format!("repos/{repo}/actions/workflows/pages.yml/runs?head_sha={commit}&per_page=1");
        let gh = ["/opt/homebrew/bin/gh", "/usr/local/bin/gh"]
            .into_iter()
            .find(|p| Path::new(p).is_file());
        let response = gh
            .and_then(|gh| {
                Command::new(gh)
                    .args(["api", "--hostname", "github.com", &endpoint])
                    .env("GH_PROMPT_DISABLED", "1")
                    .output()
                    .ok()
            })
            .filter(|r| r.status.success())
            .or_else(|| {
                Command::new("/usr/bin/curl")
                    .args([
                        "-fsS",
                        "--max-time",
                        "12",
                        &format!("https://api.github.com/{endpoint}"),
                    ])
                    .output()
                    .ok()
            })
            .filter(|r| r.status.success())
            .ok_or("Impossible de vérifier GitHub Pages pour le moment.")?;
        let data: serde_json::Value =
            serde_json::from_slice(&response.stdout).map_err(|_| "Réponse GitHub illisible.")?;
        let run = &data["workflow_runs"][0];
        Ok(match run["conclusion"].as_str() {
            Some("success") => "success",
            None => "pending",
            _ => "failure",
        }
        .to_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests;
