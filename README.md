# Tomato 2048 helper

A browser page that watches the Girls Frontline 2: Exilium Elmo Patch Up board game (<https://gf2-h5.haoplay.com/elmo-patch-up/global/start>) and recommends your next slide.

The page reads the 4x4 board from a screen share or a screenshot file. It recognizes each icon by comparing the cell to labeled example images. Then it runs an Expectimax search and shows the best direction.

The page never opens, reads, or controls the game site. You make every move yourself.

## Run the app

You need Node.js 22 or later.

1. Install the dependencies.

   ```sh
   npm install
   ```

2. Start the development server.

   ```sh
   npm run dev
   ```

3. Open the local URL that Vite prints, usually `http://localhost:5173`.

Use a Chromium browser such as Chrome or Edge. Screen capture needs `getDisplayMedia`.

## Deploy to GitHub Pages

The GitHub Actions workflow builds and deploys the site when changes are pushed to `master`, or when run manually from the Actions tab. In the repository settings, open **Pages** and set the build and deployment source to **GitHub Actions**. The published site will be available at `https://n4ver.github.io/Tomato2048/`.

## Get recommendations while you play

1. Open the game in one window and this page in a second window.
2. Click **Start capture**.
3. In the browser dialog, select the window or tab that shows the game.
4. Drag a rectangle around the 4x4 board on the frozen frame. When you release the mouse, the grid snaps to the tiles.
5. If the grid still looks wrong, change the **x**, **y**, **width**, and **height** values.
6. Click **Use this board**.
7. Make a move in the game.

The page checks the board 4 times a second. After the tiles stop moving, the page reads all 16 cells and shows a new recommendation. Steps 4 to 6 happen once. The page saves the board rectangle for the next session, and snaps it to the tiles again each time you start a capture or upload a screenshot.

Keep the page visible in its own window. Browsers slow down timers in hidden tabs, so a background tab misses moves.

If the game window moves or changes size, click **Reselect board**.

The status line shows the frame size and the board size in pixels. If the frame size changes after you align the board, the status line says so. The board box is stored as a fraction of the frame, so a resized frame stretches the box off the tiles. Click **Reselect board** when you see this message.

If the page reads a cell wrong with a confident stage, click **Save debug snapshot**. The page downloads one JSON file with the current frame, the board box, the cell readings, and your examples. Send that file with your bug report.

### Analyze a single screenshot

1. Click **Upload screenshot**.
2. Select a PNG or JPEG file of the game.
3. Select the board as in steps 4 to 6 above.

## Fix a cell the page reads wrong

Each cell in the **Board** panel shows its crop, the stage the page recognized, and a stage picker.

The page marks a cell as uncertain when the cell does not match any example closely enough. It also marks a cell as uncertain when two stages match almost equally well. While any cell is uncertain, the page holds the recommendation and lists the cells to fix.

To fix a cell, select the correct stage in its picker. The page does three things:

- It marks the cell as **(set)**.
- It saves the cell image as a new example for that stage.
- It reads the other cells again with the new example.

The page stores examples in your browser, so a stage that you label once stays recognized in later sessions.

## Read the recommendation

The **Recommendation** panel shows these items:

- The best direction, as an arrow and a name.
- The score for each of the four directions. **not possible** means that slide does not move any tile, so the game does not allow it.
- The board after the recommended slide, before the next seed appears. Compare it to the game to check the advice.
- The search depth and the time the search took.
- The observed spawn counts. Each time a new seed pile or single seed appears, the page counts it. Use these counts to set **Single-seed spawn %**.

If no direction moves any tile, the page reports that no move is left.

## Settings

Open **Stages and rules** at the bottom of the page.

| Setting | Default | What it controls |
| --- | --- | --- |
| Stages, lowest first | Seed pile, Seed, Sprout, Seedling, Young plant, Bud, Flower, Green tomato, Ripening tomato, Ripe tomato | The stage order. Two tiles of one stage merge into the next stage in this list. |
| Single-seed spawn % | 10 | The chance that a new tile is a single seed instead of a seed pile. |
| Two top-stage tiles merge | Off | Whether two tiles of the last stage merge. |
| Clear examples | | Deletes all saved examples, so every cell starts as uncertain. |
| Restore seeded examples | | Replaces your examples with the examples from the two bundled screenshots. |

The default stage order comes from the icons in two screenshots. The game has not confirmed it. Neither screenshot shows a **Ripening tomato**, so the page marks that stage as uncertain the first time it appears. Label it once. Examples, including the bundled ones, are stored by stage position. After you reorder stages, click **Clear examples** and label each stage again. If a merge in the game gives a different stage than this list predicts, edit the list. Keep **Seed pile** and **Seed** first and second, because those are the two tiles that spawn.

## How the recommendation works

The page treats each stage as a rank from 1 to 10, and an empty cell as 0. A slide moves the tiles to one side. Two touching tiles of the same rank merge into the next rank. Each tile merges at most once per move.

After each move, the game puts a new tile in a random empty cell. The page cannot know which cell or which tile, so a search that assumes one fixed future gives bad advice. Expectimax handles this. For each of your possible moves, it averages the result over every empty cell and both spawn types, weighted by their chances. Then it repeats this 3 or 4 moves ahead. It searches 4 moves ahead when every possible slide leaves 5 or fewer empty cells.

At the end of the search, a score rates each board. The score rewards these features:

- More empty cells.
- Rows and columns whose ranks rise or fall in one direction.
- Neighbors with close ranks.
- The highest rank in a corner.

The weights are hand-tuned. The result is a strong practical guess, not a proven best move.

Icon recognition does not use OCR, because the board shows pictures, not text. The page crops the middle of each cell and shrinks the crop to 12x12 pixels. Then it compares the crop to the stored examples and picks the closest stage.

## Development

| Command | Purpose |
| --- | --- |
| `npm test` | Runs the Vitest tests for game rules, the solver, recognition, and move detection. |
| `npm run build` | Type-checks the code and builds the page into `dist/`. |
| `npm run seed` | Builds `src/seed-examples.json` from the screenshots in `samples/`. |
| `npm run sample` | Writes a synthetic test board to `samples/sample-board.png`. |

The code is in `src/`:

| File | Contents |
| --- | --- |
| `game.ts` | Board type, slide and merge rules, spawn rules. |
| `solver.ts` | Expectimax search and the board score. |
| `features.ts` | Cell cropping and the pixel features for recognition. |
| `classify.ts` | Nearest-example matching, uncertainty rules, and `toBoard`. |
| `align.ts` | Snaps a dragged rectangle to the tile grid. |
| `watch.ts` | The state machine that detects when a move has finished. |
| `storage.ts` | Saved stages, examples, board rectangle, and settings. |
| `main.ts` | The page: capture, board selection, the cell editor, and results. |
