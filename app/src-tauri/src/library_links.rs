// Links authored by Composer. Do not open arbitrary repository URLs from imported packs.
pub fn allowed(url: &str) -> bool {
    matches!(
        url,
        "https://composerblueprints.com/#explorer"
            | "https://github.com/seangalliher/process-blueprints"
            | "https://github.com/seangalliher/process-blueprints#contribute"
            | "https://github.com/seangalliher/process-blueprints/tree/main/vendor-invoice-exceptions"
    )
}

#[cfg(test)]
mod tests {
    use super::allowed;

    #[test]
    fn opens_only_the_reviewed_library_destinations() {
        let repo = "https://github.com/seangalliher/process-blueprints";
        assert!(allowed(repo));
        assert!(allowed(&format!("{repo}#contribute")));
        assert!(allowed(&format!("{repo}/tree/main/vendor-invoice-exceptions")));
        assert!(allowed("https://composerblueprints.com/#explorer"));
        for suffix in ["/issues/new", "-other", "?redirect=elsewhere", "#other"] {
            assert!(!allowed(&format!("{repo}{suffix}")));
        }
        assert!(!allowed("https://github.com/another/repository"));
        assert!(!allowed("http://composerblueprints.com/#explorer"));
        assert!(!allowed("https://composerblueprints.com.example.org/#explorer"));
    }
}
