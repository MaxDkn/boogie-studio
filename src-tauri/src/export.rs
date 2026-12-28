use base64::{engine::general_purpose::STANDARD, Engine};
use std::fs::OpenOptions;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use tauri::Manager;

fn deposer(dossier: &Path, nom: &str, data: &[u8]) -> Result<PathBuf, String> {
    if !data.starts_with(b"%PDF-") {
        return Err("PDF invalide.".into());
    }
    let titre: String = nom
        .chars()
        .take(55)
        .map(|c| {
            if c.is_alphanumeric() || " -_()".contains(c) {
                c
            } else {
                '_'
            }
        })
        .collect();
    let titre = if titre.trim().is_empty() {
        "Partition"
    } else {
        titre.trim()
    };
    for n in 1..=9999 {
        let fichier = if n == 1 {
            format!("{titre}.pdf")
        } else {
            format!("{titre} ({n}).pdf")
        };
        let cible = dossier.join(fichier);
        match OpenOptions::new().write(true).create_new(true).open(&cible) {
            Ok(mut f) => {
                if let Err(e) = f.write_all(data).and_then(|_| f.sync_all()) {
                    let _ = std::fs::remove_file(&cible);
                    return Err(e.to_string());
                }
                return Ok(cible);
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Err("Trop de fichiers du même nom.".into())
}

#[tauri::command]
pub fn exporter_pdf(app: tauri::AppHandle, nom: String, pdf: String) -> Result<String, String> {
    let dossier = app.path().download_dir().map_err(|e| e.to_string())?;
    let data = STANDARD.decode(pdf).map_err(|e| e.to_string())?;
    let fichier = deposer(&dossier, &nom, &data)?;
    Ok(fichier.file_name().unwrap().to_string_lossy().into_owned())
}

#[test]
fn export_sans_ecrasement() {
    let d = std::env::temp_dir().join(format!("boogie-pdf-{}", std::process::id()));
    std::fs::create_dir(&d).unwrap();
    let a = deposer(&d, "A/B", b"%PDF-1.7 premier").unwrap();
    let b = deposer(&d, "A/B", b"%PDF-1.7 second").unwrap();
    assert_eq!(a, d.join("A_B.pdf"));
    assert_eq!(b, d.join("A_B (2).pdf"));
    assert_eq!(std::fs::read(a).unwrap(), b"%PDF-1.7 premier");
    assert!(deposer(&d, "Erreur", b"texte").is_err());
    std::fs::remove_dir_all(d).unwrap();
}
