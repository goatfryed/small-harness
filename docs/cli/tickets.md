# Ticket graph

Run `smh tickets graph <root>` in a tiny-ticket workspace to print the root's ticket tree.
Each line shows a ticket's name, type, and status.
The tree follows tiny-ticket's folder hierarchy and includes needed tickets outside it as leaves under the first ticket that needs them.

`--depth=<n>` shows descendants at most `n` levels below the root, independent of `--fold`.
It defaults to 2, which shows the research of a task; `-1` is unlimited.

Use `--fold=<type>` to hide other types behind tickets of that type, at any depth.
Fold-type tickets stay visible within the depth, and the root is never folded.
Repeat the option or supply a comma-separated list to select multiple types.

Use `--peek-depth=<n>` to show `n` levels of other types behind a fold-type ticket instead of none.
It defaults to 0; `-1` shows them without limit.
Levels count below the nearest fold-type ticket; a nested fold-type ticket restarts the count.
`--depth` still caps the whole tree, so peek never shows more than the depth allows.

Use `--recurse-depth=<n>` to print more trees after the root tree when `--fold` is set.
Each fold-type ticket under the root gets its own tree, printed as if it were the root, with the same `--depth`, `--fold`, and `--peek-depth`.
`n` counts levels of fold-type tickets from the root: `0` prints only the root tree, `-1` (the default) is unlimited.
A ticket reached more than once prints once, at its shallowest level.
Without `--fold` only the root tree prints.

Use `--output=<plain|md>` to choose where the selected trees go.
`plain` (the default) prints them to stdout, as above.
`md` writes each tree as a Markdown file `{ticket}.tree.md` next to its ticket and prints the written paths, one per line.
A file that cannot be written fails alone: the others are still written, each error goes to stderr with the path and reason, and the exit code is non-zero.
Recursion and `--depth`, `--fold`, and `--peek-depth` select what each file holds; `--output` only changes where it goes.

- Without `--fold` there is one file for the whole tree.
- With `--fold` there is one file per selected tree, down to `--recurse-depth`.
  A fold-type ticket below a tree's root links to its own file as `[tree](./file)` when that tree is selected.
- A file holds the Mermaid graph and the ticket table, with the status icons and styles from the `statuses` configuration.
  Fold-type tickets below a tree's root show a folder icon in the files, and not in `plain`.
- An existing file is overwritten.

```sh
smh tickets graph graph --fold=objective --depth=2
smh tickets graph graph --fold=objective --recurse-depth=1
smh tickets graph graph --fold=objective --output=md
```
