use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::Manager;

pub(crate) const FOLDERS: [(&str, &str); 7] = [
    ("Basses", "bass"),
    ("Chords", "chords"),
    ("Riffs", "riffs"),
    ("Licks", "licks"),
    ("Turnarounds", "turnarounds"),
    ("Intros & Endings", "intros-endings"),
    ("Mixtes", "mixed"),
];
pub(crate) static ACCES: Mutex<()> = Mutex::new(());
type Resultat<T> = Result<T, String>;
fn erreur(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Fiche {
    id: String,
    nom: String,
    famille: String,
    origine: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    favorite: Option<bool>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    midi: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    xml: String,
}

// En développement, le dépôt ouvert fait autorité. L’application installée
// sur ce Mac peut retrouver le même dépôt sans embarquer son chemin absolu.
fn projet(config: &Path, actif: Option<&Path>) -> Resultat<Option<PathBuf>> {
    let fichier = config.join("projet.json");
    if fichier.is_symlink() {
        return Err("Chemin de projet invalide.".into());
    }
    let racine = match actif {
        Some(dir) => dir.to_path_buf(),
        None if fichier.exists() => {
            serde_json::from_slice(&fs::read(&fichier).map_err(erreur)?).map_err(erreur)?
        }
        None => return Ok(None),
    };
    if !racine.is_absolute()
        || !racine.join("src-tauri/tauri.conf.json").is_file()
        || !racine.join("grille.json").is_file()
    {
        return Err(
            "Choisis le dossier boogie-studio qui contient grille.json et src-tauri.".into(),
        );
    }
    let tracks = racine.join("tracks");
    init(&tracks)?;
    if actif.is_some() {
        let valeur = serde_json::to_vec(&racine).map_err(erreur)?;
        if fs::read(&fichier).ok().as_ref() != Some(&valeur) {
            fs::create_dir_all(config).map_err(erreur)?;
            fs::write(fichier, valeur).map_err(erreur)?;
        }
    }
    Ok(Some(tracks))
}

fn racine(app: &tauri::AppHandle) -> Resultat<Option<PathBuf>> {
    #[cfg(debug_assertions)]
    let actif = Path::new(env!("CARGO_MANIFEST_DIR")).parent();
    #[cfg(not(debug_assertions))]
    let actif = None;
    projet(&app.path().app_config_dir().map_err(erreur)?, actif)
}

pub(crate) fn tracks(app: &tauri::AppHandle) -> Resultat<PathBuf> {
    racine(app)?.ok_or_else(|| "Relie d’abord l’application au projet boogie-studio.".into())
}

#[tauri::command]
pub fn link_project(app: tauri::AppHandle) -> Resultat<bool> {
    #[cfg(target_os = "macos")]
    {
        let selection = std::process::Command::new("/usr/bin/osascript")
            .args(["-e", r#"POSIX path of (choose folder with prompt "Sélectionne le dossier boogie-studio")"#])
            .output().map_err(erreur)?;
        if !selection.status.success() {
            if String::from_utf8_lossy(&selection.stderr).contains("-128") {
                return Ok(false);
            }
            return Err("Impossible d’ouvrir le sélecteur de dossiers.".into());
        }
        let chemin = String::from_utf8(selection.stdout).map_err(erreur)?;
        let _acces = ACCES.lock().map_err(erreur)?;
        projet(
            &app.path().app_config_dir().map_err(erreur)?,
            Some(Path::new(chemin.trim_end())),
        )?;
        Ok(true)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        Err("Lance npm run tauri dev depuis le projet pour le relier.".into())
    }
}

fn init(root: &Path) -> Resultat<()> {
    for rep in
        std::iter::once(root.to_path_buf()).chain(FOLDERS.iter().map(|(_, dir)| root.join(dir)))
    {
        if rep.is_symlink() {
            return Err("Dossier de bibliothèque invalide.".into());
        }
        fs::create_dir_all(rep).map_err(erreur)?;
    }
    Ok(())
}

fn dossier(root: &Path, f: &Fiche) -> Resultat<PathBuf> {
    let (_, folder) = FOLDERS
        .iter()
        .find(|(nom, _)| *nom == f.famille)
        .ok_or("Famille incorrecte.")?;
    if f.id.is_empty()
        || f.id.len() > 64
        || !f.id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        || f.nom.trim().is_empty()
    {
        return Err("Identifiant ou titre incorrect.".into());
    }
    let slug = f
        .nom
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-")
        .to_ascii_lowercase();
    let slug = if slug.is_empty() {
        "track"
    } else {
        &slug[..slug.len().min(48)]
    };
    Ok(root
        .join(folder)
        .join(format!("{}--{}", slug, f.id.to_ascii_lowercase())))
}

fn read_track(path: &Path, famille: &str, legacy: bool) -> Resultat<Fiche> {
    let (meta, midi, xml) = if legacy {
        ("infos.json", "interpretation.mid", "partition.musicxml")
    } else {
        ("metadata.json", "track.mid", "score.musicxml")
    };
    let (meta, midi, xml) = (path.join(meta), path.join(midi), path.join(xml));
    if [&meta, &midi, &xml].iter().any(|p| p.is_symlink()) {
        return Err("Lien ignoré".into());
    }
    let mut f: Fiche = serde_json::from_slice(&fs::read(meta).map_err(erreur)?).map_err(erreur)?;
    f.famille = famille.into();
    if f.origine == "catalogue" && f.id == "studio-basse" {
        return Ok(f); // La grille fournit les notes de la basse intégrée.
    }
    f.midi = STANDARD.encode(fs::read(midi).map_err(erreur)?);
    f.xml = if xml.exists() {
        fs::read_to_string(xml).map_err(erreur)?
    } else {
        String::new()
    };
    Ok(f)
}

fn lire(root: &Path) -> Resultat<(Vec<Fiche>, Vec<String>)> {
    init(root)?;
    let mut morceaux = Vec::new();
    let mut alertes = Vec::new();
    let mut ids = HashSet::new();
    for (famille, folder) in FOLDERS {
        for entree in fs::read_dir(root.join(folder)).map_err(erreur)? {
            let path = entree.map_err(erreur)?.path();
            if path.is_symlink() || !path.is_dir() || !path.join("metadata.json").exists() {
                continue;
            }
            match read_track(&path, famille, false) {
                Ok(f) if dossier(root, &f).as_ref() == Ok(&path) && ids.insert(f.id.clone()) => {
                    morceaux.push(f)
                }
                Ok(_) => alertes.push(format!("Dossier renommé ou en double — {}", path.display())),
                Err(e) => alertes.push(format!("{} — {}", path.display(), e)),
            }
        }
    }
    // Ne reprendre que les anciens imports de ce dépôt, sans toucher aux originaux.
    let old = root.with_file_name("Morceaux");
    if old.is_dir() && !old.is_symlink() {
        let mut lot = Vec::new();
        for (famille, _) in FOLDERS {
            let dir = old.join(if famille == "Chords" { "Accords" } else { famille });
            if dir.is_symlink() || !dir.is_dir() {
                continue;
            }
            for entree in fs::read_dir(dir).map_err(erreur)? {
                let path = entree.map_err(erreur)?.path();
                if path.is_symlink() || !path.is_dir() || !path.join("infos.json").exists() {
                    continue;
                }
                match read_track(&path, famille, true) {
                    Ok(f)
                        if f.origine != "catalogue"
                            && dossier(root, &f).is_ok()
                            && !root.join(".trash").join(&f.id).exists()
                            && ids.insert(f.id.clone()) =>
                    {
                        lot.push(f)
                    }
                    Ok(_) => (),
                    Err(e) => alertes.push(format!("{} — {}", path.display(), e)),
                }
            }
        }
        if !lot.is_empty() {
            match ecrire(root, &lot) {
                Ok(()) => morceaux.extend(lot),
                Err(e) => alertes.push(format!("Migration impossible — {}", e)),
            }
        }
    }
    Ok((morceaux, alertes))
}

// Préparer le lot entier avant de toucher aux versions en cours. Les dossiers
// temporaires restent hors des familles et sur le même volume.
fn ecrire(root: &Path, fiches: &[Fiche]) -> Resultat<()> {
    init(root)?;
    let tmp = root.join(format!(
        ".import-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(erreur)?
            .as_nanos()
    ));
    fs::create_dir(&tmp).map_err(erreur)?;
    let mut changements = Vec::new();
    let preparer = || -> Resultat<()> {
        let mut ids = HashSet::new();
        for f in fiches {
            let cible = dossier(root, f)?;
            if !ids.insert(&f.id) {
                return Err("Doublon dans le lot.".into());
            }
            let mut ancienne = None;
            for (_, famille) in FOLDERS {
                let path = root.join(famille).join(cible.file_name().unwrap());
                if path.is_symlink() {
                    return Err("Lien ignoré.".into());
                }
                if path.exists() {
                    if ancienne.is_some() || !path.join("metadata.json").is_file() {
                        return Err("Dossier déjà utilisé.".into());
                    }
                    for entry in fs::read_dir(&path).map_err(erreur)? {
                        let item = entry.map_err(erreur)?;
                        if !item.file_type().map_err(erreur)?.is_file()
                            || !matches!(
                                item.file_name().to_str(),
                                Some(
                                    "metadata.json" | "score.musicxml" | "track.mid" | ".DS_Store"
                                )
                            )
                        {
                            return Err("Dossier contenant des fichiers supplémentaires.".into());
                        }
                    }
                    ancienne = Some(path);
                }
            }
            let dir = tmp.join(&f.id);
            fs::create_dir(&dir).map_err(erreur)?;
            let mut info = f.clone();
            if let Some(ancienne) = &ancienne {
                // Un changement de famille ou un complément de partition conserve le favori.
                let metadata = ancienne.join("metadata.json");
                let previous: Fiche =
                    serde_json::from_slice(&fs::read(metadata).map_err(erreur)?).map_err(erreur)?;
                if previous.id != f.id {
                    return Err("Le dossier a changé.".into());
                }
                info.favorite = previous.favorite;
                let finder = ancienne.join(".DS_Store");
                if finder.is_file() {
                    fs::copy(finder, dir.join(".DS_Store")).map_err(erreur)?;
                }
            }
            let midi = STANDARD.decode(&f.midi).map_err(erreur)?;
            if !midi.starts_with(b"MThd") {
                return Err("MIDI invalide.".into());
            }
            fs::write(dir.join("track.mid"), midi).map_err(erreur)?;
            if !f.xml.is_empty() {
                fs::write(dir.join("score.musicxml"), &f.xml).map_err(erreur)?;
            }
            info.midi.clear();
            info.xml.clear();
            fs::write(
                dir.join("metadata.json"),
                serde_json::to_vec_pretty(&info).map_err(erreur)?,
            )
            .map_err(erreur)?;
            changements.push((dir, cible, ancienne, tmp.join(format!(".ancien-{}", f.id))));
        }
        Ok(())
    };
    let mut preparer = preparer;
    if let Err(e) = preparer() {
        let _ = fs::remove_dir_all(&tmp);
        return Err(e);
    }
    for (i, (dir, cible, ancienne, backup)) in changements.iter().enumerate() {
        let resultat = ancienne
            .as_ref()
            .map_or(Ok(()), |p| fs::rename(p, backup))
            .and_then(|_| fs::rename(dir, cible));
        if let Err(e) = resultat {
            for (neuf, actuel, precedent, sauve) in changements[..=i].iter().rev() {
                if !neuf.exists() {
                    fs::rename(actuel, neuf).map_err(erreur)?;
                }
                if let Some(p) = precedent {
                    if sauve.exists() {
                        fs::rename(sauve, p).map_err(erreur)?;
                    }
                }
            }
            let _ = fs::remove_dir_all(&tmp);
            return Err(erreur(e));
        }
    }
    let _ = fs::remove_dir_all(tmp);
    Ok(())
}

enum Edit<'a> {
    Rename(&'a str),
    Favorite(bool),
    Delete,
}

// Chercher par identifiant et vérifier le titre et le dossier avant toute modification.
fn edit_track(root: &Path, id: &str, previous: &str, action: Edit<'_>) -> Resultat<()> {
    use std::io::Write;
    let title = match action {
        Edit::Rename(name) => name.trim(),
        _ => previous,
    };
    if title.is_empty() || title.chars().count() > 255 || title.chars().any(char::is_control) {
        return Err("Titre invalide.".into());
    }
    init(root)?;
    let mut found = None;
    for (family, folder) in FOLDERS {
        for entry in fs::read_dir(root.join(folder)).map_err(erreur)? {
            let path = entry.map_err(erreur)?.path();
            let metadata = path.join("metadata.json");
            if path.is_symlink() || !path.is_dir() || metadata.is_symlink() || !metadata.is_file() {
                continue;
            }
            let mut data: serde_json::Value =
                serde_json::from_slice(&fs::read(&metadata).map_err(erreur)?).map_err(erreur)?;
            if data["id"] != id {
                if matches!(action, Edit::Rename(_))
                    && data["nom"]
                        .as_str()
                        .is_some_and(|n| n.trim().to_lowercase() == title.to_lowercase())
                {
                    return Err("Un morceau porte déjà ce titre.".into());
                }
                continue;
            }
            let mut track: Fiche = serde_json::from_value(data.clone()).map_err(erreur)?;
            track.famille = family.into();
            if found.is_some() || track.nom != previous || dossier(root, &track)? != path {
                return Err("La bibliothèque a changé. Recharge-la avant de continuer.".into());
            }
            match action {
                Edit::Rename(_) => {
                    track.nom = title.into();
                    data["nom"] = title.into();
                }
                Edit::Favorite(value) => data["favorite"] = value.into(),
                Edit::Delete => (),
            }
            let target = dossier(root, &track)?;
            found = Some((
                path,
                target,
                serde_json::to_vec_pretty(&data).map_err(erreur)?,
            ));
        }
    }
    let (source, target, mut data) = found.ok_or("Morceau introuvable dans tracks/.")?;
    if matches!(action, Edit::Delete) {
        // Déplacement atomique sur le même volume, sans effacer les fichiers.
        let trash = root.join(".trash");
        let archive = trash.join(id);
        for dir in [&trash, &archive] {
            if dir.is_symlink() {
                return Err("Corbeille invalide.".into());
            }
            fs::create_dir_all(dir).map_err(erreur)?;
        }
        let date = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(erreur)?
            .as_nanos();
        let backup = archive.join(date.to_string());
        fs::create_dir(&backup).map_err(erreur)?;
        let destination = backup.join(source.file_name().unwrap());
        if let Err(e) = fs::rename(source, destination) {
            let _ = fs::remove_dir(backup);
            let _ = fs::remove_dir(archive);
            return Err(erreur(e));
        }
        return Ok(());
    }
    if source != target && (target.try_exists().map_err(erreur)? || target.is_symlink()) {
        return Err("Le dossier de destination existe déjà.".into());
    }
    data.push(b'\n');
    let tmp = root.join(format!(".rename-{}-{}", std::process::id(), id));
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp)
        .map_err(erreur)?;
    let result = (|| -> Resultat<()> {
        file.write_all(&data).map_err(erreur)?;
        drop(file);
        if source != target {
            fs::rename(&source, &target).map_err(erreur)?;
        }
        if let Err(e) = fs::rename(&tmp, target.join("metadata.json")) {
            if source != target {
                fs::rename(&target, &source).map_err(erreur)?;
            }
            return Err(erreur(e));
        }
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}

#[tauri::command]
pub fn rename_track(
    app: tauri::AppHandle,
    id: String,
    previous: String,
    title: String,
) -> Resultat<()> {
    let _acces = ACCES.lock().map_err(erreur)?;
    edit_track(&tracks(&app)?, &id, &previous, Edit::Rename(&title))
}

#[tauri::command]
pub fn set_favorite(
    app: tauri::AppHandle,
    id: String,
    previous: String,
    favorite: bool,
) -> Resultat<()> {
    let _acces = ACCES.lock().map_err(erreur)?;
    edit_track(&tracks(&app)?, &id, &previous, Edit::Favorite(favorite))
}

#[tauri::command]
pub fn delete_track(app: tauri::AppHandle, id: String, previous: String) -> Resultat<()> {
    let _acces = ACCES.lock().map_err(erreur)?;
    edit_track(&tracks(&app)?, &id, &previous, Edit::Delete)
}

#[tauri::command]
pub fn lire_collection(app: tauri::AppHandle) -> Resultat<(Vec<Fiche>, Vec<String>, bool)> {
    let _acces = ACCES.lock().map_err(erreur)?;
    let Some(dir) = racine(&app)? else {
        return Ok((vec![], vec![], false));
    };
    let (morceaux, alertes) = lire(&dir)?;
    Ok((morceaux, alertes, true))
}

#[tauri::command]
pub fn classer(app: tauri::AppHandle, fiches: Vec<Fiche>) -> Resultat<()> {
    let _acces = ACCES.lock().map_err(erreur)?;
    ecrire(&tracks(&app)?, &fiches)
}

#[tauri::command]
pub fn montrer_dossier(app: tauri::AppHandle) -> Resultat<()> {
    let root = tracks(&app)?;
    init(&root)?;
    let programme = if cfg!(target_os = "macos") {
        "open"
    } else if cfg!(target_os = "windows") {
        "explorer"
    } else {
        "xdg-open"
    };
    std::process::Command::new(programme)
        .arg(root)
        .spawn()
        .map_err(erreur)?;
    Ok(())
}

#[test]
fn classe_et_recharge_sans_perdre_le_midi() {
    let tmp = std::env::temp_dir().join(format!("boogie-test-{}", std::process::id()));
    let root = tmp.join("tracks");
    let mut fiche = Fiche {
        id: "abc".into(),
        nom: "Étude / 1".into(),
        famille: "Riffs".into(),
        origine: "paire".into(),
        favorite: None,
        midi: STANDARD.encode(b"MThd-test"),
        xml: "<score-partwise/>".into(),
    };
    ecrire(&root, &[fiche.clone()]).unwrap();
    let avant = dossier(&root, &fiche).unwrap();
    assert_eq!(fs::read(avant.join("track.mid")).unwrap(), b"MThd-test");
    assert_eq!(
        fs::read_to_string(avant.join("score.musicxml")).unwrap(),
        fiche.xml
    );
    fs::write(avant.join(".DS_Store"), b"finder").unwrap();
    edit_track(&root, "abc", &fiche.nom, Edit::Favorite(true)).unwrap();
    fiche.famille = "Licks".into();
    let mut invalide = fiche.clone();
    invalide.id = "../a".into();
    assert!(ecrire(&root, &[fiche.clone(), invalide]).is_err());
    assert!(avant.exists());
    ecrire(&root, &[fiche.clone()]).unwrap();
    assert!(!avant.exists());
    let (lot, alertes) = lire(&root).unwrap();
    assert!(alertes.is_empty());
    assert_eq!(lot.len(), 1);
    assert_eq!(lot[0].famille, "Licks");
    assert_eq!(lot[0].favorite, Some(true));
    assert_eq!(lot[0].midi, fiche.midi);
    assert_eq!(lot[0].xml, fiche.xml);
    fiche.famille = "Mixtes".into();
    ecrire(&root, &[fiche.clone()]).unwrap();
    let mixte = dossier(&root, &fiche).unwrap();
    assert!(mixte.starts_with(root.join("mixed")));
    assert!(mixte.join("track.mid").is_file());
    assert!(mixte.join("score.musicxml").is_file());
    assert_eq!(lire(&root).unwrap().0.len(), 1);
    fs::remove_dir_all(tmp).unwrap();
}

#[test]
fn partage_le_dossier_du_projet_avec_la_version_installee() {
    let tmp = std::env::temp_dir().join(format!("boogie-projet-{}", std::process::id()));
    let config = tmp.join("config");
    let depot = tmp.join("mon projet");
    assert_eq!(projet(&config, None).unwrap(), None);
    fs::create_dir_all(depot.join("src-tauri")).unwrap();
    fs::write(depot.join("src-tauri/tauri.conf.json"), "{}").unwrap();
    fs::write(depot.join("grille.json"), "[]").unwrap();
    let attendu = Some(depot.join("tracks"));
    assert_eq!(projet(&config, Some(&depot)).unwrap(), attendu);
    assert_eq!(projet(&config, None).unwrap(), attendu);
    fs::remove_dir_all(&depot).unwrap();
    assert!(projet(&config, None).is_err());
    fs::remove_dir_all(tmp).unwrap();
}

#[test]
fn migrate_project_imports_without_overwriting_edits() {
    let tmp = std::env::temp_dir().join(format!("boogie-migration-{}", std::process::id()));
    let old = tmp.join("Morceaux/Accords/Roll in C--abc");
    fs::create_dir_all(&old).unwrap();
    fs::write(
        old.join("infos.json"),
        r#"{"id":"abc","nom":"Roll in C","famille":"Accords","origine":"midi"}"#,
    )
    .unwrap();
    fs::write(old.join("interpretation.mid"), b"MThd-test").unwrap();
    let root = tmp.join("tracks");
    let (mut fiches, alertes) = lire(&root).unwrap();
    assert!(alertes.is_empty());
    assert_eq!(fiches.len(), 1);
    assert_eq!(fiches[0].famille, "Chords");
    let dest = root.join("chords/roll-in-c--abc");
    assert_eq!(fs::read(dest.join("track.mid")).unwrap(), b"MThd-test");
    assert!(dest.join("metadata.json").exists());
    assert!(old.join("interpretation.mid").exists());
    fiches[0].famille = "Basses".into();
    ecrire(&root, &fiches).unwrap();
    assert!(!dest.exists());
    assert!(root.join("bass/roll-in-c--abc/track.mid").exists());
    assert_eq!(lire(&root).unwrap().0.len(), 1);
    assert!(edit_track(&root, "abc", "Outdated", Edit::Delete).is_err());
    edit_track(&root, "abc", "Roll in C", Edit::Delete).unwrap();
    assert!(!root.join("bass/roll-in-c--abc").exists());
    assert!(lire(&root).unwrap().0.is_empty());
    assert!(old.join("interpretation.mid").exists());
    let saved = fs::read_dir(root.join(".trash/abc"))
        .unwrap()
        .next()
        .unwrap()
        .unwrap()
        .path();
    assert_eq!(
        fs::read(saved.join("roll-in-c--abc/track.mid")).unwrap(),
        b"MThd-test"
    );
    fs::remove_dir_all(tmp).unwrap();
}

#[test]
fn rename_preserves_files_and_rejects_conflicts() {
    let tmp = std::env::temp_dir().join(format!("boogie-rename-{}", std::process::id()));
    let root = tmp.join("tracks");
    let track = Fiche {
        id: "abc".into(),
        nom: "Blue".into(),
        famille: "Riffs".into(),
        origine: "paire".into(),
        favorite: None,
        midi: STANDARD.encode(b"MThd-test"),
        xml: "<score-partwise/>".into(),
    };
    ecrire(&root, &[track.clone()]).unwrap();
    let bass = root.join("bass/shuffle-en-do--studio-basse");
    fs::create_dir(&bass).unwrap();
    fs::write(
        bass.join("metadata.json"),
        r#"{"id":"studio-basse","nom":"Shuffle en do","famille":"Basses","origine":"catalogue"}"#,
    )
    .unwrap();
    let before = dossier(&root, &track).unwrap();
    fs::write(before.join("notes.txt"), b"extra").unwrap();
    for invalid in ["  ", "shuffle EN DO", "bad\nname"] {
        assert!(edit_track(&root, "abc", "Blue", Edit::Rename(invalid)).is_err());
    }
    let after = root.join("riffs/slow-roll--abc");
    fs::create_dir(&after).unwrap();
    assert!(edit_track(&root, "abc", "Blue", Edit::Rename("Slow Roll")).is_err());
    fs::remove_dir(&after).unwrap();
    assert!(edit_track(&root, "abc", "Outdated", Edit::Rename("Slow Roll")).is_err());
    edit_track(&root, "abc", "Blue", Edit::Rename("Slow Roll")).unwrap();
    assert!(!before.exists());
    assert_eq!(fs::read(after.join("notes.txt")).unwrap(), b"extra");
    edit_track(&root, "abc", "Slow Roll", Edit::Rename("Slow Roll!")).unwrap();
    edit_track(
        &root,
        "studio-basse",
        "Shuffle en do",
        Edit::Rename("Bass in C"),
    )
    .unwrap();
    assert!(!bass.exists());
    assert!(root
        .join("bass/bass-in-c--studio-basse/metadata.json")
        .is_file());
    let (tracks, errors) = lire(&root).unwrap();
    assert!(errors.is_empty());
    assert_eq!(tracks.len(), 2);
    let renamed = tracks.iter().find(|f| f.id == "abc").unwrap();
    assert_eq!(renamed.nom, "Slow Roll!");
    edit_track(&root, "studio-basse", "Bass in C", Edit::Favorite(true)).unwrap();
    assert_eq!(
        lire(&root)
            .unwrap()
            .0
            .iter()
            .find(|f| f.id == "studio-basse")
            .unwrap()
            .favorite,
        Some(true)
    );
    edit_track(&root, "studio-basse", "Bass in C", Edit::Delete).unwrap();
    assert_eq!(lire(&root).unwrap().0.len(), 1);
    assert_eq!(renamed.midi, track.midi);
    assert_eq!(renamed.xml, track.xml);
    assert_eq!(
        tracks.iter().find(|f| f.id == "studio-basse").unwrap().nom,
        "Bass in C"
    );
    fs::remove_dir_all(tmp).unwrap();
}
