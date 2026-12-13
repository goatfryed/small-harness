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

```text
$ smh tickets tree graph --fold=objective
graph [objective, running]
  change-a [change, ready]
    spike-a [spike, done]
  sub [objective, ready]
```
