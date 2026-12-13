# smh

Package `@small-harness/smh`; CLI `smh`.

Views over the tiny tools for developers and agents.

## `smh tickets tree <root>`

Prints the ticket tree from a root ticket as indented console text, one ticket per line with its type and status.
The tree follows tiny-ticket's folder hierarchy, plus tickets outside it that a ticket in it needs.
Those show by key, as leaves under the first ticket that needs them.
Run it where tiny-ticket's configuration lives.

- `--fold=<type>`: ticket types whose levels the peek depth counts; repeatable or a comma list.
- `--peek-depth=<n>`, default 1: levels of fold-type tickets, from the root, that show all their tickets.
  Beyond it, a fold-type ticket shows only its fold-type descendants.
  `-1` is unlimited; `0` folds even the root.
- `--recurse-depth=<n>`, default 0: levels of fold-type tickets, below the root, that get their own tree file.
  `0` is no recursion; `-1` is unlimited.

```text
$ smh tickets tree graph --fold=objective
graph [objective, running]
  change-a [change, ready]
    spike-a [spike, done]
  sub [objective, ready]
```

### Recursion

With a recurse depth other than 0, the root's tree prints as a markdown list,
and each fold-type ticket within the recurse depth gets its tree written next to it, such as `sub/objective.tree.md`.
A ticket reached more than once gets one file.
In these trees, fold-type tickets below the root are marked 📁 and show only their fold-type descendants;
those with a tree file link to it.
Links in the printed tree are relative to the root ticket's folder, as if saved as its `.tree.md`.
Existing tree files are overwritten.

```text
$ smh tickets tree graph --fold=objective --recurse-depth=1
- graph [objective, running]
  - change-a [change, ready]
    - spike-a [spike, done]
  - 📁 sub [objective, ready] [tree](./graph/sub/objective.tree.md)
```
