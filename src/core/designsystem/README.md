# Orata design system

[Material 3 Expressive](https://m3.material.io) components with the Orata theme. Run the app and
open `/design-system` to see every token and component, in light and dark.

## Tokens

| Token       | Where               | Use                                              |
| ----------- | ------------------- | ------------------------------------------------ |
| Color roles | `assets/tokens.css` | `bg-primary`, `text-on-surface-variant`          |
| Type scale  | `assets/theme.css`  | `text-title-medium`, `text-label-large`          |
| Shape scale | `assets/theme.css`  | `rounded-corner-xs` … `rounded-corner-xxl`       |
| Elevation   | `assets/tokens.css` | `shadow-elevation-1` … `shadow-elevation-3`      |
| Motion      | `assets/tokens.css` | `var(--motion-fast-spatial)` in a transition     |
| State layer | `assets/main.css`   | `state-layer` (hover 8%, focus and press 10%)    |
| Interaction | `assets/main.css`   | `transition-morph`, `focus-ring`, `touch-target` |

Motion uses the expressive scheme: _spatial_ springs for size, position and shape, _effects_ springs
for color and opacity. All of them become instant under `prefers-reduced-motion`. Decorative shapes
may turn with `animate-shape-spin` (`assets/theme.css`), or with `animate-shape-drift` (no step)
when they lack quarter-turn symmetry; pair either with `motion-reduce:animate-none`.

## Components

Each component lives in a folder named after it in kebab-case, e.g.
`@/core/designsystem/icon-button/OraIconButton.vue`. `OraList` and `OraListItem` share `list/`. Tests go
in a `__tests__/` folder inside the component's folder, and helpers used by more than one component
go in `shared/`. Prefix a new component with `Ora`.

| Component                    | M3 component                        | Main props                                                                                                                                                           |
| ---------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OraButton`                  | Buttons                             | `variant`, `size` xs–xl, `shape`, `selected`, `as`                                                                                                                   |
| `OraButtonGroup`             | Connected button group              | `options`, `selected`, `selection`, `size` s/m, `fill`                                                                                                               |
| `OraSplitButton`             | Split button (filled, medium)       | `label`, `menuLabel`, `items`, `disabled`                                                                                                                            |
| `OraIconButton`              | Icon buttons                        | `label`, `variant`, `size`, `width`, `selected`                                                                                                                      |
| `OraFab`                     | FAB, extended FAB                   | `label`, `size`, `color`, `extended`                                                                                                                                 |
| `OraChip`                    | Chips (filter, assist, suggestion)  | `variant`, `selected`, `elevated`, `as`; slot `icon`                                                                                                                 |
| `OraTextField`               | Text fields (outlined, filled)      | `variant`, `label`, `error`, `supportingText`, `readonly`; stacked: `size`, `multiline`, `information`, `success`, `locked`, `clearable`, `prefixText`, `suffixText` |
| `OraTextArea`                | Text fields (filled, multi-line)    | `label`, `rows`                                                                                                                                                      |
| `OraCard`                    | Cards                               | `variant`                                                                                                                                                            |
| `OraList`, `OraListItem`     | Lists (expressive, segmented)       | list: `animated`; item: `as`; slots `leading`, `headline`, `supporting`, `trailing`                                                                                  |
| `OraAnimatedList`            | — (Orata)                           | `tag`; keyed items fade in and out, the rest slide into place                                                                                                        |
| `OraSheet`                   | Side sheets; bottom sheet on phones | `title`, `overline`, `titleId`, `covered`, `level`; emits `dismiss`                                                                                                  |
| `OraModalSheet`              | Side sheet with scrim and close     | `title`, `overline`, `closeLabel`, `covered`, `receded`, `returnFocus`                                                                                               |
| `OraDialog`                  | Basic dialog                        | `title`; slots `hero`, `actions`                                                                                                                                     |
| `OraOverlay`                 | — (Orata)                           | holds one `v-if` sheet or dialog                                                                                                                                     |
| `OraSnackbar`                | Snackbar                            | `action`; slot `icon`                                                                                                                                                |
| `OraSwitch`                  | Switch (with icons)                 | `v-model`, `disabled`                                                                                                                                                |
| `OraTabs`                    | Primary and secondary tabs          | `options`, `v-model`, `label`, `panelId`, `variant`                                                                                                                  |
| `OraSearchField`             | Search                              | `v-model`, `label`, `variant`                                                                                                                                        |
| `OraSelectMenu`              | Menu on a button                    | `label`, `options`, `selected`, `size` s/m                                                                                                                           |
| `OraMonthStrip`              | — (Orata)                           | `month`, `disablePrevious`, `disableNext`                                                                                                                            |
| `OraBusyStatus`              | — (Orata)                           | text in the slot                                                                                                                                                     |
| `OraNavRailItem`             | Navigation rail                     | `label`, `icon`, `expanded`                                                                                                                                          |
| `OraLinearProgress`          | Linear progress                     | `value` (none: indeterminate), `label`, `thickness`, `wavy`                                                                                                          |
| `OraCircularProgress`        | Circular progress                   | `value` (none: indeterminate), `label`, `size`, `wavy`, `amplitude`, `wavelength`                                                                                    |
| `OraBadge`                   | Badges                              | `label`                                                                                                                                                              |
| `OraDivider`                 | Divider                             | `vertical`; text in the slot                                                                                                                                         |
| `OraStandardButtonGroup`     | Standard button group               | `label`, `size`; buttons in the slot                                                                                                                                 |
| `OraFabMenu`                 | FAB menu                            | `label`, `items`; slot `icon`                                                                                                                                        |
| `OraInputChip`               | Chips (input)                       | `label`, `selected`; slot `leading`; emits `remove`                                                                                                                  |
| `OraCheckbox`                | Checkbox                            | `v-model`, `indeterminate`, `error`, `disabled`                                                                                                                      |
| `OraRadioButton`             | Radio button                        | `v-model`, `value`, `name`, `disabled`                                                                                                                               |
| `OraSlider`                  | Sliders (standard, centered, range) | `v-model` (a pair is a range), `label`, `size`, `centered`, `stops`                                                                                                  |
| `OraDatePicker`              | Date picker (calendar)              | `v-model`, `min`, `max`, `today`                                                                                                                                     |
| `OraDatePickerDialog`        | Date picker (modal, modal input)    | `date`, `min`, `max`; emits `select`, `close`                                                                                                                        |
| `OraTimePicker`              | Time picker (dial, input)           | `v-model` (`HH:MM`), `hour12`, `mode`                                                                                                                                |
| `OraTimePickerDialog`        | Time picker (modal)                 | `time`, `hour12`; emits `select`, `close`                                                                                                                            |
| `OraMenu`                    | Vertical menu                       | `label`, `items`, `align`, `side`; slot `trigger`                                                                                                                    |
| `OraTooltip`                 | Tooltips (plain, rich)              | `text`, `title`, `side`; slot `actions`                                                                                                                              |
| `OraNavBar`, `OraNavBarItem` | Navigation bar (flexible)           | `label`; item: `label`, `icon`, `horizontal`, `badge`, `as`                                                                                                          |
| `OraTopAppBar`               | Top app bars (small, flexible)      | `title`, `subtitle`, `size`, `centered`, `scrolled`                                                                                                                  |
| `OraToolbar`                 | Toolbars (docked, floating)         | `label`, `variant`, `color`, `vertical`; slot `fab`                                                                                                                  |
| `OraBottomSheet`             | Bottom sheet (modal)                | `title`; slot `footer`; emits `close`                                                                                                                                |
| `OraFullScreenDialog`        | Full-screen dialog                  | `title`, `action`; emits `close`, `action`                                                                                                                           |
| `OraLoadingIndicator`        | Loading indicator                   | `label`, `size`, `contained`                                                                                                                                         |
| `OraCarousel`                | Carousel                            | `label`, `items`, `variant`; slot `item`                                                                                                                             |
| `OraTag`                     | — (Orata)                           | `color` secondary/primary/warning/error, `size` s/m                                                                                                                  |
| `OraEmptyState`              | — (Orata)                           | `title`, `description`; slots `icon`, default (the action)                                                                                                           |
| `OraBanner`                  | — (Orata)                           | `tone`, slot `icon`                                                                                                                                                  |
| `OraAvatar`                  | — (Orata)                           | `initials`, `size` xs/sm/md, `src` (picture; initials show while it loads or when it fails)                                                                          |
| `CategoryIcon`, `FamilyIcon` | — (Orata)                           | `category`, `src` (the backend's picture); `labelled`                                                                                                                |
| `OraSleepingIcon`            | — (Orata)                           | `labelled`                                                                                                                                                           |
| `OraMaskedAmount`            | — (Orata)                           | `value`, `mask`, `masked`; the digits roll both ways                                                                                                                 |
| `OraRollingNumber`           | — (Orata)                           | `from`, `to`, `morph`; emits `done`                                                                                                                                  |

## Overlays

Side sheets and dialogs are overlays, not routes. A screen keeps one `useOverlay()` (from
`shared/useOverlay.ts`) per overlay and puts the component in an `OraOverlay`:

```vue
<OraOverlay>
  <WalletEditSheet v-if="editing.isOpen" @close="editing.close()" />
</OraOverlay>
```

`OraOverlay` teleports to `body`, locks page scroll and runs the exit animation. While any overlay
is open, `App.vue` makes the page inert and Back closes the top one. A component placed in
`OraOverlay` must have a single root element, or the transition cannot animate it: nest a dialog's
`OraOverlay` inside the sheet, not beside it.
It emits `left` once the overlay has played its exit and is gone, e.g. to give the focus back.

`OraBottomSheet`, `OraFullScreenDialog`, `OraDatePickerDialog` and `OraTimePickerDialog` go in an
`OraOverlay` too. Their Escape and focus handling is `shared/useModalFocus.ts`.

Components that can be a link take `as`: pass `RouterLink` with `to`, or `ComingSoonLink` for a
screen that is not built yet. Colors that a variant does not offer are set with an important
utility, e.g. `class="bg-on-primary-container!"`.

## Phones

Below Tailwind's `sm` (40rem) the signed-in screens follow the phone page of the design:

- `layout/OraBottomNav` (navigation bar and FAB) replaces the navigation rail; the steps of the
  family flows have neither.
- Headings are compact app bars. A screen's own header button is left out where the FAB or the screen
  offers the same.
- `OraSheet`, and so every side sheet, is a bottom sheet with a drag handle. A sheet moves in with
  `sm:translate-x-*` and `max-sm:translate-y-*`.
- A bottom sheet with content takes the whole height, however little it holds (M3 sheets hug their
  content): 48px below the top, or 64px when it is stacked on another. A sheet rendered inside
  another one knows that (`sheet/sheetLevel.ts`); one beside it takes `level`. Dialogs hug their
  content.
- Stacked sheets look like iOS's, on every width (M3 does not stack them): only the top one and the
  edge of the one right under it show. `OraModalSheet`'s `receded` steps a sheet back, and with more
  than one on top hides it.

Style a difference with `max-sm:` classes. Where the phone has other elements, use `useIsPhone()`
(from `shared/useIsPhone.ts`), which covers the same widths and is false in jsdom.

## List motion

`useListMotion` (from `shared/useListMotion.ts`) animates a list whose items change, like Android's
`RecyclerView`: removed items fade out, the rest slide to their new places, new ones fade in, and the
list's height follows. Give the list element `ref` and `relative`, each item a `data-motion-key`,
and pass the composable something that changes with the items:

```ts
const list = useTemplateRef('list')
useListMotion(() => list.value, groups)
```

## Where Orata differs from M3

The design canvas wins for these; everything else follows M3.

| Part                | M3 default                  | Orata                                                                                                                         |
| ------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Text field          | Floating label, 4px corners | Label above, `--radius-field` (14px)                                                                                          |
| Card                | 12px corners                | `--radius-card` (32px)                                                                                                        |
| Segmented list      | 16px / 4px corners, 2px gap | 24px / 6px corners, 3px gap                                                                                                   |
| List item text      | Body large headline         | 15px semibold headline                                                                                                        |
| Button label        | Baseline weight             | Semibold                                                                                                                      |
| Outlined button     | `on-surface-variant` label  | `primary` label                                                                                                               |
| FAB                 | Elevation 3, no press morph | Elevation 1, rounds fully while pressed                                                                                       |
| Floating text field | 4px corners                 | `--radius-field`; the label above stays the default                                                                           |
| Stacked text field  | —                           | Sizes 56/48/40, information line beside the hint, success and locked states, clear, prefix and suffix (FigCraft `Text Field`) |
| Picker selection    | Circle                      | `--radius-field` square on days and years                                                                                     |
| Menu                | Elevation 2, 16px corners   | 20px corners, 14px item corners                                                                                               |

The new transaction sheet also departs from its canvas where M3 decides: buttons use the M3 sizes
(the canvas draws 44px wallet chips and 48px date and picker buttons; these are 40px with a 48px
touch target), icon buttons are 40px, and the split button's menu half turns fully round while its
menu is open. The canvas wins for the filter chip (a pill that squares off when selected, with no
leading check) and the multi-line field (label inside a 24px filled container).

The other screens follow the same rule: M3 button and icon button sizes replace the canvas's odd
heights (36px to 48px buttons become 40px with a 48px touch target), the filter badge keeps the
canvas's primary color, side sheets share one 480px width and a 32% scrim, and the sleep and wake
dialogs use the dialog component's own motion. That covers the header actions too
(`layout/OraHeaderActions`): the account is a 40px icon button holding an initial (32px in the phone home header,
which also holds the balance toggle) that opens the My Account side sheet. The canvas's
unread dot is left out until the backend has notifications. `OraSheet` hides its overline line when the
sheet has none (My Account).

A category with a picture from the backend (`CategoryIcon`'s `src`) shows it as it comes, with the
picture's own rounder background instead of the canvas's rounded square. The vector icon stands in
when the picture cannot be loaded.

The components that no screen uses yet follow M3, with these simplifications: carousel items keep
their size while scrolling; the wavy indicators and the loading indicator approximate the M3 shapes
and springs; the standard button group widens the pressed button without squeezing its neighbours;
and the top app bar collapses when the caller sets `scrolled`, not along with the scroll.

## Not covered

M3 Expressive replaces the segmented buttons, the navigation drawer and the bottom app bar with the
connected button group, the expanded navigation rail and the docked toolbar, so they are not built.
The one exception is in `layout/`: a section with several screens lists them in `OraNavPanel` beside
the rail, and in the modal `OraNavDrawer` where the panel does not fit.
Also missing: the search view, the date range picker as a component (`transaction/DateRangeFilter`
has one for the filters), submenus, the standard (non-modal) bottom and side sheets, and the other
colors and sizes of the split button.

## Dark status colors

The design has no dark value for `success`, `warning` and `info` (and their containers), so its
light ones would apply in the dark, where income in `success` is hard to read on `surface`.
`tokens.css` gives them dark values at the M3 tones of the other roles, until the design has its own.
