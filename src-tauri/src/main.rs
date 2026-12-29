#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod collection;
mod export;
mod piano;
mod publication;

#[tauri::command]
fn grille_blues() -> [String; 12] {
    serde_json::from_str(include_str!("../../grille.json")).expect("Grille de blues invalide")
}

fn main() {
    tauri::Builder::default()
        .manage(piano::Entrees::default())
        .invoke_handler(tauri::generate_handler![
            export::exporter_pdf,
            collection::link_project,
            collection::lire_collection,
            collection::classer,
            collection::rename_track,
            collection::delete_track,
            collection::set_favorite,
            collection::montrer_dossier,
            publication::publication_preview,
            publication::publish_library,
            publication::pages_status,
            grille_blues,
            piano::ecouter_midi,
            piano::fermer_midi
        ])
        .run(tauri::generate_context!())
        .expect("Impossible de démarrer Boogie Studio");
}

#[test]
fn grille_en_do() {
    let grille = grille_blues();
    assert_eq!(grille[0], "C7");
    assert_eq!(grille[4], "F7");
    assert_eq!(&grille[8..11], ["G7", "F7", "C7"]);
    assert!(matches!(grille[11].as_str(), "C7" | "G7"));
}
