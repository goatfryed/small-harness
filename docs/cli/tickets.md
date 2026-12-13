# Ticket graph

Run `smh tickets graph <root>` in a tiny-ticket workspace to print the root's ticket tree.
Each line shows a ticket's name, type, and status.
The tree follows tiny-ticket's folder hierarchy and includes needed tickets outside it as leaves under the first ticket that needs them.

Use `--fold=<type>` to select ticket types whose levels the peek depth counts.
Repeat the option or supply a comma-separated list to select multiple types.
`--peek-depth=<n>` defaults to 2 and counts fold-type tickets from the root.
Within that depth every ticket is shown.
A fold-type ticket beyond the depth shows only its fold-type descendants, hiding other types behind it.
Use `--peek-depth=0` to fold even the root or `--peek-depth=-1` for unlimited depth.

```sh
smh tickets graph graph --fold=objective --peek-depth=1
```
