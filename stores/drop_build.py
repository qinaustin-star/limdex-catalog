"""Substitute the standalone catalog's page-side Drop Detection controls."""
from pathlib import Path
from textwrap import indent


def transform(content):
    """Require each integration point exactly once so source changes fail closed."""
    def replace(start, end, value):
        nonlocal content
        if content.count(start) != 1 or content.count(end) != 1:
            raise ValueError(f"Expected a single Drop Detection boundary: {start!r}, {end!r}")
        left = content.index(start)
        right = content.index(end, left)
        content = content[:left] + value + content[right:]

    page = Path(__file__).with_name("drop_main.js").read_text(encoding="utf8")
    replace("  // --- Drop Detection (ported", "  // Reads all extended custom inputs",
            indent(page, "  ") + "\n")
    replace("    if (dropDetectionEnabled())", "    return st;",
            "    if (dropHidden) {\n      st.drop = dropHidden;\n      st.active = true;\n    }\n")
    replace("    if (st.drop) {", "  // True if any custom input",
            "    return !st.drop || !st.drop.has(item[25]);\n  }\n\n")
    replace("const dropToggleBtn =", "// --- delete mode button ---",
            "const clearDrop = setupDropToggle(document.getElementById('drop-detection-toggle'));\n\n")
    replace("  // Deactivate Drop Detection too", "  // Let the site reset its own search state",
            "  clearDrop();\n"
            "  document.getElementById('filter-button-custom-clear-all').style.display = 'none';\n\n")
    if content.count("if (!catalogReady ||") != 1:
        raise ValueError("Expected exactly one export readiness check")
    content = content.replace("if (!catalogReady ||", "if (!catalogReady || dropPending ||")
    if any(name in content for name in ("rcf_drop_cfg", "RCF_DROP_STATE", "RCF_DROP_CONFIG",
                                         "loadDropCfg", "isDropCandidate", "rcfDropCfg")):
        raise ValueError("Companion Drop Detection logic remained in the standalone catalog")
    return content
