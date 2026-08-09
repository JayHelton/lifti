# Bundled fonts

Both faces are self-hosted so the app keeps its pixel typography offline. Each
is the `latin` subset published by Google Fonts and is licensed under the
[SIL Open Font License 1.1](https://openfontlicense.org/).

| File | Family | Used for |
| --- | --- | --- |
| `press-start-2p-latin.woff2` | [Press Start 2P](https://fonts.google.com/specimen/Press+Start+2P) by CodeMan38 | Headings, buttons, labels, nav |
| `jersey-10-latin.woff2` | [Jersey 10](https://fonts.google.com/specimen/Jersey+10) by Sarah Cadigan-Fried | Body copy, sets, reps and weights |

Jersey 10 is the body face because its digits stay unambiguous at small sizes —
several pixel fonts draw `5` close enough to `S` to make `115 lb × 5` hard to
read. It is condensed, so `style.css` applies `size-adjust: 132%` to line it up
with Press Start 2P at the same `rem` sizes.
