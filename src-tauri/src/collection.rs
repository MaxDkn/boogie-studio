use base64::{engine::general_purpose::STANDARD, Engine};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::Manager;

const FAMILLES: [&str; 6] = [
    "Basses",
    "Accords",
    "Riffs",
    "Licks",
    "Turnarounds",
    "Mixtes",
];
static ACCES: Mutex<()> = Mutex::new(());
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
    #[serde(default, skip_serializing_if = "String::is_empty")]
    midi: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    xml: String,
}

fn racine(app: &tauri::AppHandle) -> Resultat<PathBuf> {
    Ok(app.path().app_data_dir().map_err(erreur)?.join("Morceaux"))
}

fn init(root: &Path) -> Resultat<()> {
    for rep in std::iter::once(root.to_path_buf()).chain(FAMILLES.iter().map(|f| root.join(f))) {
        if rep.is_symlink() {
            return Err("Dossier de bibliothèque invalide.".into());
        }
        fs::create_dir_all(rep).map_err(erreur)?;
    }
    Ok(())
}

fn dossier(root: &Path, f: &Fiche) -> Resultat<PathBuf> {
    if !FAMILLES.contains(&f.famille.as_str())
        || f.id.is_empty()
        || f.id.len() > 64
        || !f.id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
        || f.nom.trim().is_empty()
    {
        return Err("Identifiant ou famille incorrecte.".into());
    }
    let titre: String = f
        .nom
        .chars()
        .take(40)
        .map(|c| {
            if c.is_alphanumeric() || c == ' ' || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    Ok(root
        .join(&f.famille)
        .join(format!("{}--{}", titre.trim(), f.id)))
}

fn lire(root: &Path) -> Resultat<(Vec<Fiche>, Vec<String>)> {
    init(root)?;
    let mut morceaux = Vec::new();
    let mut alertes = Vec::new();
    for famille in FAMILLES {
        for entree in fs::read_dir(root.join(famille)).map_err(erreur)? {
            let path = entree.map_err(erreur)?.path();
            if path.is_symlink() || !path.is_dir() || !path.join("infos.json").exists() {
                continue;
            }
            let charger = || -> Resultat<Fiche> {
                let info = path.join("infos.json");
                let son = path.join("interpretation.mid");
                let partition = path.join("partition.musicxml");
                if [&info, &son, &partition].iter().any(|p| p.is_symlink()) {
                    return Err("Lien ignoré".into());
                }
                let mut f: Fiche =
                    serde_json::from_slice(&fs::read(info).map_err(erreur)?).map_err(erreur)?;
                f.famille = famille.into();
                if dossier(root, &f)? != path {
                    return Err("Dossier renommé".into());
                }
                f.midi = STANDARD.encode(fs::read(son).map_err(erreur)?);
                if partition.exists() {
                    f.xml = fs::read_to_string(partition).map_err(erreur)?;
                }
                Ok(f)
            };
            match charger() {
                Ok(f)
                    if f.origine == "catalogue"
                        && f.id
                            .strip_prefix("studio-")
                            .is_some_and(|id| id.parse::<usize>().is_ok()) =>
                {
                    // Conserver les anciens fichiers hors des familles, même si on les a modifiés.
                    let archive = root.join(".catalogue-v13");
                    let dest = archive.join(path.file_name().unwrap());
                    if archive.is_symlink()
                        || dest.exists()
                        || dest.is_symlink()
                        || fs::create_dir_all(&archive)
                            .and_then(|_| fs::rename(&path, &dest))
                            .is_err()
                    {
                        alertes.push(format!("Impossible d’archiver {}", f.nom));
                    }
                }
                Ok(f) => morceaux.push(f),
                Err(e) => alertes.push(format!("{} — {}", path.display(), e)),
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
            for famille in FAMILLES {
                let path = root.join(famille).join(cible.file_name().unwrap());
                if path.is_symlink() {
                    return Err("Lien ignoré.".into());
                }
                if path.exists() {
                    if ancienne.is_some() || !path.join("infos.json").is_file() {
                        return Err("Dossier déjà utilisé.".into());
                    }
                    for entry in fs::read_dir(&path).map_err(erreur)? {
                        let item = entry.map_err(erreur)?;
                        if !item.file_type().map_err(erreur)?.is_file()
                            || !matches!(
                                item.file_name().to_str(),
                                Some(
                                    "infos.json"
                                        | "partition.musicxml"
                                        | "interpretation.mid"
                                        | ".DS_Store"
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
            if let Some(ancienne) = &ancienne {
                let finder = ancienne.join(".DS_Store");
                if finder.is_file() {
                    fs::copy(finder, dir.join(".DS_Store")).map_err(erreur)?;
                }
            }
            let midi = STANDARD.decode(&f.midi).map_err(erreur)?;
            if !midi.starts_with(b"MThd") {
                return Err("MIDI invalide.".into());
            }
            fs::write(dir.join("interpretation.mid"), midi).map_err(erreur)?;
            if !f.xml.is_empty() {
                fs::write(dir.join("partition.musicxml"), &f.xml).map_err(erreur)?;
            }
            let mut info = f.clone();
            info.midi.clear();
            info.xml.clear();
            fs::write(
                dir.join("infos.json"),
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

#[tauri::command]
pub fn lire_collection(app: tauri::AppHandle) -> Resultat<(Vec<Fiche>, Vec<String>)> {
    let _acces = ACCES.lock().map_err(erreur)?;
    lire(&racine(&app)?)
}

#[tauri::command]
pub fn classer(app: tauri::AppHandle, fiches: Vec<Fiche>) -> Resultat<()> {
    let _acces = ACCES.lock().map_err(erreur)?;
    ecrire(&racine(&app)?, &fiches)
}

#[tauri::command]
pub fn montrer_dossier(app: tauri::AppHandle) -> Resultat<()> {
    let root = racine(&app)?;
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
    let root = std::env::temp_dir().join(format!("boogie-test-{}", std::process::id()));
    fs::create_dir(&root).unwrap();
    let mut fiche = Fiche {
        id: "abc".into(),
        nom: "Étude / 1".into(),
        famille: "Riffs".into(),
        origine: "paire".into(),
        midi: STANDARD.encode(b"MThd-test"),
        xml: "<score-partwise/>".into(),
    };
    ecrire(&root, &[fiche.clone()]).unwrap();
    let avant = dossier(&root, &fiche).unwrap();
    assert_eq!(
        fs::read(avant.join("interpretation.mid")).unwrap(),
        b"MThd-test"
    );
    assert_eq!(
        fs::read_to_string(avant.join("partition.musicxml")).unwrap(),
        fiche.xml
    );
    fs::write(avant.join(".DS_Store"), b"finder").unwrap();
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
    assert_eq!(lot[0].midi, fiche.midi);
    assert_eq!(lot[0].xml, fiche.xml);
    fiche.famille = "Mixtes".into();
    ecrire(&root, &[fiche.clone()]).unwrap();
    let mixte = dossier(&root, &fiche).unwrap();
    assert!(mixte.starts_with(root.join("Mixtes")));
    assert!(mixte.join("interpretation.mid").is_file());
    assert!(mixte.join("partition.musicxml").is_file());
    assert_eq!(lire(&root).unwrap().0.len(), 1);
    let ancien = Fiche {
        id: "studio-1".into(),
        origine: "catalogue".into(),
        ..fiche.clone()
    };
    ecrire(&root, &[ancien.clone()]).unwrap();
    let (reste, alertes) = lire(&root).unwrap();
    assert!(alertes.is_empty());
    assert_eq!(reste.len(), 1);
    assert_eq!(reste[0].id, fiche.id);
    assert!(root
        .join(".catalogue-v13")
        .join(dossier(&root, &ancien).unwrap().file_name().unwrap())
        .join("interpretation.mid")
        .is_file());
    fs::remove_dir_all(root).unwrap();
}
