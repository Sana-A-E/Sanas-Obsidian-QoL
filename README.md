# Sana's QoL

A modular Quality of Life plugin for Obsidian that adds essential workflow enhancements, Markdown table rendering support for lists and callouts, UI decluttering tools, and integration improvements for Obsidian and third-party plugins.

⚠️ Experimental. Feedback welcome! Do report bugs so we can squash them. 🪳

---

## Table of Contents
- [Features Overview](#features-overview)
  - [🙈 File/Folder Hider](#-filefolder-hider)
  - [📊 Markdown Table Improvements](#-markdown-table-improvements)
  - [🪄 UX Improvements](#-ux-improvements)
- [Documentation](#documentation)
  - [File/Folder Hider Module](docs/file-hider.md)
  - [Markdown Table Improvements Module](docs/markdown-tables.md)
  - [UX Improvements Module](docs/ux-improvements.md)
- [License](#license)

---

## Features Overview

### 👁️ File/Folder Hider
Selectively hide unwanted or irrelevant files and folders across Obsidian and make.md Navigator so they don't clutter your workspace.
- **Pattern Modes**: Match by Exact name/path, Substring, Wildcard (`*.tmp`, `z_*`), or Regular Expressions.
- **Selective Targets**: You chan selectively choose to hide from one place and not from another. Supported targets: native File Explorer, Search results, or Make.md Navigator.
- **Right-Click Shortcut**: Easily right-click any item in the file explorer and Make.md Navigator to hide it instantly from both places.
- **Automatic Path Updates**: Hidden file paths update automagically if you rename or move items, making them remain hidden.

### 📊 Markdown Table Improvements
You can now have lists, checkboxes, code blocks, callouts, and blockquotes directly inside native Obsidian Markdown table cells using native Obsidian markdown.
- **Multiline Content**: Support for multiline cells via `Shift+Enter` or `<br>` line breaks.
- **Lists & Indentation**: Full support for bulleted, numbered, and multi-level tabbed lists inside cells.
- **Checkboxes**: Interactive and rendered to-do items (`- [ ]`, `- [x]`) inside cells. Can also have a multiple level hiearchy.
- **Code Blocks & Callouts**: Multiline code snippets and blockquotes/callouts formatted cleanly inside cells.

### 🪄 UX Improvements
Practical editor quality-of-life enhancements for note taking and formatting.
- **Foldout (`<details><summary>`)**: Wrap selected text or insert foldout blocks at the caret position.
  - **Smart Title Generation**: Automatically summarizes the selection using the first X characters rounded to the nearest word.
  - **Format Menu Integration**: Right-click on selected text to quickly access **Format → Foldout** (above **Code**).

---

## 📘 Documentation

For detailed usage guides and walkthroughs, check out the documentation folder:

- 🙈 **[File/Folder Hider Documentation](docs/file-hider.md)** — Learn how to define rules, use matching patterns (Exact, Substring, Wildcard, Regex), configure target views, and use context menu shortcuts.
- 📊 **[Markdown Table Improvements Documentation](docs/markdown-tables.md)** — Detailed guide on using multiline lists, code blocks, checkboxes, blockquotes, and callouts inside Markdown table cells.
- 🪄 **[UX Improvements Documentation](docs/ux-improvements.md)** — Guide on using foldouts, title length customization, commands, and context menu actions.

---

## License
MIT License.
Made by Sana with 💗 (and a huge help of AI.)