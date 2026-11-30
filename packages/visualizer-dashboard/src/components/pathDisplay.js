/**
 * Shortens source paths for display using package roots recorded by the scan.
 * These helpers leave graph IDs and exported paths unchanged and fall back to
 * the original text when an older graph has no matching root.
 */
/** Normalizes separators and trailing slashes for root comparisons. */
function normalize(path) {
    const normalized = path.replace(/\\/g, "/");
    return normalized === "/" ? normalized : normalized.replace(/\/+$/, "");
}
/** Identifies drive-letter and UNC roots, which are matched case-insensitively. */
function isWindowsPath(path) {
    return /^[a-z]:(\/|$)/i.test(path) || path.startsWith("//");
}
/** Formats a path relative to its nearest recorded package root. */
export function displayPath(filePath, packageRoots = []) {
    const normalized = normalize(filePath);
    // Try the most specific package first when package roots are nested.
    const roots = packageRoots.map(normalize).sort((a, b) => b.length - a.length);
    for (const root of roots) {
        const windows = isWindowsPath(root);
        const candidate = windows ? normalized.toLowerCase() : normalized;
        const prefix = windows ? root.toLowerCase() : root;
        if (candidate === prefix)
            return ".";
        // Require a path boundary so a root such as /app does not match /apple.
        const withSeparator = prefix.endsWith("/") ? prefix : `${prefix}/`;
        if (candidate.startsWith(withSeparator)) {
            return normalized.slice(withSeparator.length);
        }
    }
    return filePath;
}
/** Shortens recorded paths embedded in analyzer explanations and traces. */
export function displayPathsInText(text, packageRoots = []) {
    const roots = packageRoots.map(normalize).sort((a, b) => b.length - a.length);
    for (const root of roots) {
        if (root === "/")
            continue;
        // Match either separator and escape root characters with regex meanings.
        const pattern = root
            .split("/")
            .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
            .join("[\\\\/]");
        text = text.replace(new RegExp(`(^|[\\s("'=])${pattern}[\\\\/]`, isWindowsPath(root) ? "gi" : "g"), "$1");
    }
    return text;
}
