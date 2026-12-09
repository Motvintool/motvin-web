@AGENTS.md

## Lists and numbers (Inspirations)

- Every list comes from the backend a batch at a time: define it in `src/lib/inspirations/lists.ts` and show it with `usePagedList` (`src/components/inspirations/usePagedList.ts`). Never fetch a whole list to show part of it.
- Menu and filter numbers come from the backend with the list's first batch (or `/meta`), never counted in the browser.
- Things asked for by id come in one request (`appsByIds`, `getScreens`, `flowsByIds`), never one request per item.
- The search box and Buddy run in the backend (`motvin-backend/src/modules/guide`); files shared with it must stay identical (`guideCopiesSync.test.ts`).
- `npm run build` first runs `npm run check:lists` (`src/lib/inspirations/listRules.test.ts` and `answerShapes.test.ts`), which fails if any of this is broken — for any new feature too: a data function that gets a list must page (`offset`/`limit`) or ask by `ids`, and components fetch only through a data file.
