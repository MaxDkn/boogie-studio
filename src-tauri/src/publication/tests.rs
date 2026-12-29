use super::*;
use std::time::{SystemTime, UNIX_EPOCH};

struct Project(PathBuf);
impl Drop for Project {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn save(root: &Path, file: &str, text: &str) {
    let path = root.join(file);
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, text).unwrap();
}

fn init() -> Project {
    let root = std::env::temp_dir().join(format!(
        "boogie-git-{}-{}",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir(&root).unwrap();
    let remote = root.join(".remote.git");
    for args in [
        vec!["init", "-b", "main"],
        vec!["config", "user.name", "Studio Test"],
        vec!["config", "user.email", "studio@example.invalid"],
        vec!["config", "commit.gpgsign", "false"],
        vec!["init", "--bare", remote.to_str().unwrap()],
        vec!["remote", "add", "origin", remote.to_str().unwrap()],
    ] {
        read(&root, &args).unwrap();
    }
    save(
        &root,
        "tracks/bass/old--bass/metadata.json",
        r#"{"id":"bass","nom":"Old"}"#,
    );
    save(
        &root,
        "tracks/licks/gone/metadata.json",
        r#"{"id":"gone","nom":"Gone"}"#,
    );
    save(&root, "grille.json", include_str!("../../../grille.json"));
    read(&root, &["add", "tracks", "grille.json"]).unwrap();
    read(&root, &["commit", "-m", "Initial"]).unwrap();
    read(&root, &["push", "-u", "origin", "main"]).unwrap();
    Project(root)
}

#[test]
fn publishes_reviewed_music_only() {
    let project = init();
    let root = &project.0;
    assert!(preview(root).unwrap().changes.is_empty());
    fs::remove_dir_all(root.join("tracks/bass/old--bass")).unwrap();
    fs::remove_dir_all(root.join("tracks/licks/gone")).unwrap();
    save(
        root,
        "tracks/bass/new--bass/metadata.json",
        r#"{"id":"bass","nom":"New"}"#,
    );
    save(
        root,
        "tracks/riffs/riff/metadata.json",
        r#"{"id":"riff","nom":"Riff"}"#,
    );
    save(root, "tracks/riffs/riff/track.mid", "MThd");
    save(
        root,
        "tracks/riffs/riff/score.musicxml",
        "<score-partwise/>",
    );
    save(root, "tracks/riffs/riff/private.txt", "private");
    save(
        root,
        "grille.json",
        &serde_json::to_string(&["C7"; 12]).unwrap(),
    );
    save(root, "src/App.tsx", "staged");
    read(root, &["add", "src/App.tsx"]).unwrap();
    save(root, "src/App.tsx", "unstaged");
    let index = read(root, &["write-tree"]).unwrap();
    let p = preview(root).unwrap();
    assert_eq!(read(root, &["write-tree"]).unwrap(), index);
    assert_eq!(
        p.changes
            .iter()
            .map(|c| (c.label, c.title.as_str()))
            .collect::<Vec<_>>(),
        [
            ("Renommage", "Old → New"),
            ("Ajout", "Riff"),
            ("Suppression", "Gone"),
            ("Modification", "Grille de blues")
        ]
    );
    let hash = publish(root, &p.repo, &p.revision).unwrap();
    assert_eq!(read(root, &["rev-parse", "origin/main"]).unwrap(), hash);
    assert_eq!(read(root, &["rev-parse", "HEAD"]).unwrap(), hash);
    let files = read(
        &root.join(".remote.git"),
        &["ls-tree", "-r", "--name-only", "main"],
    )
    .unwrap();
    assert_eq!(
        files.lines().collect::<Vec<_>>(),
        [
            "grille.json",
            "tracks/bass/new--bass/metadata.json",
            "tracks/riffs/riff/metadata.json",
            "tracks/riffs/riff/score.musicxml",
            "tracks/riffs/riff/track.mid"
        ]
    );
    assert_eq!(read(root, &["show", ":src/App.tsx"]).unwrap(), "staged");
    assert_eq!(
        fs::read_to_string(root.join("src/App.tsx")).unwrap(),
        "unstaged"
    );
    assert!(preview(root).unwrap().changes.is_empty());
}

#[test]
fn refuses_changed_preview_and_unpublished_code() {
    let project = init();
    let root = &project.0;
    let before = read(root, &["rev-parse", "HEAD"]).unwrap();
    save(
        root,
        "tracks/bass/old--bass/metadata.json",
        r#"{"id":"bass","nom":"New"}"#,
    );
    let p = preview(root).unwrap();
    save(
        root,
        "tracks/bass/old--bass/metadata.json",
        r#"{"id":"bass","nom":"Other"}"#,
    );
    assert!(publish(root, &p.repo, &p.revision).is_err());
    let p = preview(root).unwrap();
    assert!(publish(root, "other/repo", &p.revision).is_err());
    save(root, "local", "not published");
    read(root, &["add", "local"]).unwrap();
    read(root, &["commit", "-m", "Code"]).unwrap();
    assert!(publish(root, &p.repo, &p.revision).is_err());
    assert_eq!(
        read(&root.join(".remote.git"), &["rev-parse", "main"]).unwrap(),
        before
    );
}

#[test]
fn filters_private_files_and_non_github_destinations() {
    assert!(!allowed("tracks/riffs/.rename-tmp/metadata.json"));
    assert!(!allowed("tracks/test/private/score.musicxml"));
    assert!(!allowed("tracks/riffs/example/file.mp3"));
    assert_eq!(
        github("git@github.com:MaxDkn/boogie-studio.git").unwrap(),
        "MaxDkn/boogie-studio"
    );
    assert!(github("https://github.com.evil.example/a/b").is_err());
    assert!(github("https://github.com/a/b\nhttps://github.com/c/d").is_err());
}

#[test]
fn rejects_divergent_remote_without_moving_local_head() {
    let project = init();
    let root = &project.0;
    let before = read(root, &["rev-parse", "HEAD"]).unwrap();
    save(
        root,
        "grille.json",
        &serde_json::to_string(&["C7"; 12]).unwrap(),
    );
    let p = preview(root).unwrap();
    let tree = read(root, &["rev-parse", "HEAD^{tree}"]).unwrap();
    let other = read(
        root,
        &["commit-tree", &tree, "-p", &before, "-m", "Remote change"],
    )
    .unwrap();
    let remote = root.join(".remote.git");
    read(
        root,
        &[
            "push",
            remote.to_str().unwrap(),
            &format!("{other}:refs/heads/main"),
        ],
    )
    .unwrap();
    assert_eq!(publish(root, &p.repo, &p.revision).unwrap_err(), SYNC);
    assert_eq!(read(root, &["rev-parse", "HEAD"]).unwrap(), before);
    assert_eq!(read(&remote, &["rev-parse", "main"]).unwrap(), other);
    assert_eq!(preview(root).unwrap().revision, p.revision);
}

#[test]
fn publishes_favorites_and_deletions_without_trash() {
    let project = init();
    let root = &project.0;
    let path = "tracks/bass/old--bass/metadata.json";
    save(root, path, r#"{"id":"bass","nom":"Old","favorite":true}"#);
    save(root, "tracks/.trash/gone/1/metadata.json", "private");
    fs::remove_dir_all(root.join("tracks/licks/gone")).unwrap();
    let changes = preview(root).unwrap();
    assert_eq!(
        changes.changes.iter().map(|c| c.label).collect::<Vec<_>>(),
        ["Favori +", "Suppression"]
    );
    publish(root, &changes.repo, &changes.revision).unwrap();
    assert!(read(root, &["show", &format!("origin/main:{path}")])
        .unwrap()
        .contains("\"favorite\":true"));
    let files = read(root, &["ls-tree", "-r", "--name-only", "origin/main"]).unwrap();
    assert!(!files.contains("gone"));
    save(root, path, r#"{"id":"bass","nom":"Old","favorite":false}"#);
    assert_eq!(preview(root).unwrap().changes[0].label, "Favori −");
}
