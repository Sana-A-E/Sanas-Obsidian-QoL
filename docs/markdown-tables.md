# Markdown Table Improvements

The **Markdown Table Improvements** module in **Sana's QoL** enhances how Obsidian renders Markdown tables. 

Standard Markdown tables in Obsidian restrict cells to simple inline formatting like bold or italics. This module allows you to render full **rich text**, **multiline lists**, **checkboxes**, **code blocks**, **blockquotes**, and **callouts** inside table cells.

---

## Features & Supported Formatting

- **Multiline Cells**: Add line breaks inside any table cell using `Shift+Enter` (or standard `<br>` tags).
- **Bullet & Numbered Lists**: Render indented, multi-level lists with full tabbing support.
- **Interactive Checkboxes**: Create to-do lists (`- [ ]` and `- [x]`) directly inside table cells. Multi-level to-do lists are supported.
- **Code Blocks**: Display multiline formatted code blocks (```code```) inside cells.
- **Blockquotes & Callouts**: Use quote blocks (`> quote`) and callout boxes (`> [!NOTE]`) inside cells.

---

## Getting Started

1. Open Obsidian **Settings** and navigate to **Sana's QoL**.
2. Enable the **Markdown Table Improvements** toggle under the **Modules** section.
3. Once enabled, your previously plain tables will automatically render rich formatting in cells.

![Markdown Table Overview](images/markdown-table-overview.png)

---

## How to Use Rich Text in Table Cells

To insert multiline elements inside a table cell, separate lines using **`Shift+Enter`** in edit mode (which inserts `<br>` tags behind the scenes without breaking table rows. If you are writing in source code view, use `<br>` tags directly).

### 1. Multiline Lists & Indentation

You can add bullet points or numbered lists inside cells, including nested sub-items:

```markdown
| Item | Tasks |
| --- | --- |
| Project A | - [ ] Write documentation<br>  - [ ] Add screenshots<br>  - [x] Code review |
| Project B | 1. Setup project<br>2. Install dependencies<br>  - Sub-task A |
```

![Lists and Checkboxes in Table Cells](images/markdown-table-lists-checkboxes.png)

---

### 2. Checkboxes (To-Do Lists)

Add interactive or rendered checkboxes using standard Markdown syntax:

- `- [ ] Task to do`
- `- [x] Completed task`

---

### 3. Code Blocks

Render multiline code snippets inside table cells by wrapping code in triple backticks:

```markdown
| Function | Snippet |
| --- | --- |
| Helper | ```js<br>function hello() {<br>  console.log("Hello!");<br>}<br>``` |
```

---

### 4. Blockquotes & Callouts

Use standard blockquote or callout syntax inside cells:

```markdown
| Type | Example |
| --- | --- |
| Quote | > This is a blockquote inside a table cell |
| Callout | > [!NOTE]<br>> Important note inside a table cell |
```

![Code Blocks and Callouts in Table Cells](images/markdown-table-code-callouts.png)

---

## Editing Table Cells in Live Preview

- **Viewing**: Tables automatically render with rich formatting, lists, callouts, and code blocks.
- **Editing**: Click directly into any cell to edit its raw Markdown text. While active, the cell switches to standard edit mode so you can type freely.
- **Finished Editing**: Click away or move your caret out of the cell. The cell will automatically update and re-render with rich formatting intact.
