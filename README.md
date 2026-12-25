# RankAnything

Rank anything from 0 to 10, decimals included (5.64 is fine).

**Category** (Christmas) → **Lists** (Christmas 2024, 2025, 2026) → **Items**, each with a score.

## Screenshots

![Home page](screenshots/1-home.png)

| Category page | Adding an item |
| :---: | :---: |
| ![Category page](screenshots/2-christmas.png) | ![Adding an item](screenshots/6-add-item.png) |
| **A ranked list** | **Batch add** |
| ![A ranked list](screenshots/3-list-open.png) | ![Batch add](screenshots/7-batch-add.png) |
| **Every list combined** | **Grails only** |
| ![The combined view](screenshots/4-combined.png) | ![The Grails filter](screenshots/5-grails.png) |
| **Another category** | **On a phone** |
| ![The Films category](screenshots/8-films.png) | <img src="screenshots/9-phone.png" alt="Phone layout" width="200"> |

<sub>The rankings, scores and artwork shown are made up.</sub>

## Run

    npm start

Then open http://127.0.0.1:3001. Needs Node 18 or newer, with no dependencies to install.

## Using it

- Type a score straight into a row and press Enter or Tab. The list re-sorts itself.
- Each list also has its own **Overall** rating, set on the list's card. It is separate from the average of its items, and rated lists show their place (#1, #2…).
- **Batch Add** takes one item per line: `Die Hard | 8.75` (the score is optional).
- **Combined** ranks every item in a category together, across all its lists.
- **Export** saves one category, pictures included, as a `.json` file. **Import** loads it back.

Your data is in `data/rankings.json` (the previous save is kept as `rankings.json.bak`), with pictures in `data/images/`.

## License

[MIT](LICENSE) © cozyreplay
