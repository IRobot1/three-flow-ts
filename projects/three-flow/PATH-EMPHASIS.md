# Explicit path emphasis

A host can keep inspectable route emphasis separate from selection and layout. Pass the exact edge IDs and, optionally, a filter for application-defined visibility such as a floor or signal view. Flow checks only the identified edge and its visible ancestry. It never expands to adjacent edges and does not infer a process impact.

```ts
const paths = new FlowPathEmphasis(diagram)
const change = paths.update(simulatorReportedEdgeIds, edge => inActiveView(edge))
for (const edge of change.exited) restoreAppearance(edge)
for (const edge of change.entered) emphasizeAppearance(edge)
```

The appearance functions belong to the host. If the material is shared, don't mutate it in place: use a host-managed override or a dedicated overlay. Calls with the same visible edge objects return no changes. Unknown and duplicate IDs are ignored. An edge replaced with an object using the same ID exits and its replacement enters. Call `clear()` for the last exit list before dismantling the view.

Validation from the repository root: `npx ng build three-flow`, then `node --test tests/path-emphasis.test.mjs`.
