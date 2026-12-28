use midir::{MidiInput, MidiInputConnection};
use std::sync::Mutex;
use tauri::{ipc::Channel, State};

pub type Entrees = Mutex<Vec<MidiInputConnection<()>>>;

fn note_jouee(message: &[u8]) -> Option<u8> {
    match message {
        [statut, note, vitesse] if statut & 0xf0 == 0x90 && *vitesse > 0 => Some(*note),
        _ => None,
    }
}

#[tauri::command]
pub fn fermer_midi(entrees: State<'_, Entrees>) -> Result<(), String> {
    entrees.lock().map_err(|e| e.to_string())?.clear();
    Ok(())
}

#[tauri::command]
pub fn ecouter_midi(entrees: State<'_, Entrees>, canal: Channel<u8>) -> Result<(), String> {
    let mut connexions = entrees.lock().map_err(|e| e.to_string())?;
    connexions.clear();
    let piano = || MidiInput::new("Boogie Studio").map_err(|e| e.to_string());
    for port in piano()?.ports() {
        let sortie = canal.clone();
        let connexion = piano()?.connect(
            &port,
            "Piano",
            move |_, message, _| {
                if let Some(note) = note_jouee(message) {
                    let _ = sortie.send(note);
                }
            },
            (),
        );
        if let Ok(connexion) = connexion {
            connexions.push(connexion);
        }
    }
    if connexions.is_empty() {
        return Err("Aucune entrée MIDI".into());
    }
    Ok(())
}

#[test]
fn seules_les_attaques_comptent() {
    assert_eq!(note_jouee(&[0x91, 48, 80]), Some(48));
    assert_eq!(note_jouee(&[0x90, 48, 0]), None);
    assert_eq!(note_jouee(&[0x80, 48, 60]), None);
    assert_eq!(note_jouee(&[0xb0, 64, 127]), None);
    assert_eq!(note_jouee(&[0xf8]), None);
}
