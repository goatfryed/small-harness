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

```sh
smh tickets graph graph --fold=objective --depth=2
```
