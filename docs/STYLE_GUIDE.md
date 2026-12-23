# Planet Style Guide
Below is a brief summary of code standards we'd like to keep with this project.  For the most part this follows the [Angular Style Guide](https://angular.io/guide/styleguide), but in a more concise way so you have a quick-to-read reference guide.
## Editor Config
Most modern editors automatically discover and use the repository's `.editorconfig` file. For editors without native support, install an EditorConfig plugin. See the [EditorConfig documentation](https://editorconfig.org) for specific installation instructions.

This will help with a few things: maintaining 2 space indentations, ensuring there is a newline at the end of each file, and removing unnecessary whitespace at the end of a line.
## Angular & TypeScript
### Template & Style
If the HTML & CSS are fewer than 12 lines total, please keep the `template` and `style` in the `.component.ts` file.  Otherwise, you should move one or both to separate `.component.html` or `.component.scss` file(s).

If there are more than 12 lines, but the component has little to no TypeScript functionality, then an exception can be made if code reviewers agree to it.

### ESLint
Run `npm run lint` to check the Angular application with `eslint.config.mjs`. Install the pre-push hook with:

```sh
npm run install-hooks
```

The hook runs `npm run lint` in both the repository root and `gateway/`.
### Naming
We follow the standard Angular naming and would like to stick to simple names for files and classes.  Each name should follow the format:
```text
<feature><sub-feature?><type>
```
For files the different parts should be separated with a dash, for class names we should use camel case.  Here are some examples:
#### Courses Component
```text
File: courses.component.ts
Class name: CoursesComponent
```
#### Resources Review Service
```text
File: resources-review.service.ts
Class name: ResourcesReviewService
```
We suggest using max one sub-feature word to keep file and class names from getting too long.

#### Other Files
Scripts, folders and other files outside the Angular app also use lowercase words separated by dashes (`scripts/couchdb-setup.sh`, `scripts/design/courses-progress/`). Markdown docs are uppercase with underscores between words (`README.md`, `docs/STYLE_GUIDE.md`). Use an underscore anywhere else only when an outside name requires it, such as a CouchDB database (`courses_progress`) or design document (`_auth`).

#### Forbidden Name

Please don't use the following name for variable since it is used by our `entrypoint` script in our production docker container.

|      Name      	|            Note           	|
|:--------------:	|:-------------------------:	|
| planet-db-host 	| used in the docker script 	|
| planet-db-port 	| used in the docker script 	|

### i18n
Planet uses Angular's `i18n` support to translate our content and make it accessible. Text can be marked for translation with the `i18n` attribute. For example, `<p i18n>Text to be translated</p>`.

Angular supports interpolation inside i18n-marked elements, so `<p i18n>Hello {{name}}</p>` is valid translatable content. Don't add `i18n` when the element has no text of its own, either empty or only interpolation such as `<p>{{interpolatedString}}</p>`, because translators would get nothing but a placeholder.

If text of an attribute needs to be translated, add an attribute with the format `i18n-x`, where `x` is the attribute to translate. For example, `<img src="oleImg" i18n-title title="Example image" />`.

For more information, see the [Angular i18n documentation](https://angular.dev/guide/i18n).

### App Directory Structure
Within the `src/app` directory, each feature should have its own directory.  Within that directory as we add sub-features, if there are more than 9 files we should create a sub-directory with the same naming convention as files (i.e. Resources Review would be in a `resources-review` directory).

Count distinct concerns rather than raw files when applying that threshold.  A component's `.html`, `.scss` and `.spec.ts` belong with its `.ts` and count once, so a directory of six components is not sprawling even at 20 files; a directory of 20 unrelated services is, at the same count.

The `src/app/shared` directory is intended for files which are used across different features — a file whose only consumer is one feature belongs in that feature instead.  Within `shared`, group by the capability a file serves (`auth`, `database`, `tables`, `text`, …) rather than by file kind; there is deliberately no `services` or `directives` bucket.  Import shared files through the `@shared/*` alias (`@shared/ui/planet-message.service`); files in the same bucket import each other relatively (`./sibling`).

### Component File Naming
Component files should be named after their page/feature and follow Angular's standard naming pattern:
```text
feature.component.ts      // Component logic
feature.component.html    // Component template
feature.component.scss    // Component styles
```

### Code Comments
We follow a minimalist approach to code comments:

- Keep comments sparse and meaningful
- Only add comments when logic is complex and not immediately obvious from the code itself
- Use clear, descriptive method and variable names instead of comments when possible
- For complex algorithms or business rules that may not be intuitive, include a brief explanation
- Avoid redundant comments

### SCSS Style
For CSS class names, keep them descriptive and concise. Feature or role of the class should be a prefix separated with a dash from the rest of the name.

### Variables
#### Color & Theme Variables
All color variables should be defined in `src/app/_variables.scss`:
- Use Material's theme system (`$primary`, `$accent`, `$warn`)
- Define semantic variables (e.g., `$light-grey` not `$color-1`)
- Use Material's `mat-color()` function to access theme colors
- Never hardcode color values

#### Screen Size Variables
Default breakpoint variables in `_variables.scss`:
```scss
$screen-md: 1000px;  // Medium screen breakpoint
$screen-sm: 780px;   // Small screen breakpoint
$screen-xs: 480px;   // Extra small screen breakpoint
```

### Reusability
We would like to make our classes reusable across components when possible.  When creating a new class, make sure to consider if this can be used across current or in development components.  If so, please create the class in the `styles.scss` file.

If, in the future, the `styles.scss` file becomes so large it is difficult to manage, we will break it up into different files.

Use a class when every page wants the same values, a mixin in `src/app/_mixins.scss` when the values differ by page, and the component's own styles when only one page needs the rule.

### Test classes
For unit tests it is easier to locate tags with a specific unit test class that has a prefix `km-`.  These __should not be used for any CSS styling__.  By limiting these to unit test use it allows people working on testing to remove unused `km-` classes knowing that they are not affecting the site in any way.

### Shared SCSS Variables
Please put variables in `src/app/_variables.scss`.

## Unit & End-to-end Testing
### Classes
Please use specific test classes to query the HTML elements when testing.  These can be added directly to the HTML template and should have the prefix `km-` to let people working on the SCSS know that this class is for testing only.  By using specific test classes we can ensure consistent testing even as the CSS changes.

## UI Styles
### Color Usage
Use Angular Material's color system with these conventions for buttons:

- Default: Primary color (blue) for standard actions
  - Use `mat-button` or `mat-raised-button color="primary"`
- Accent color (yellow) for attention-drawing actions
  - Use `mat-button` or `mat-raised-button color="accent"`
- Warning color (red) for destructive actions
  - Use `mat-button` or `mat-raised-button color="warn"`
- Grey (default with no color attribute) for secondary actions
  - Use `mat-button` without color attribute
- Disabled state automatically applies grey
  - Use [disabled]= "condition"

Common patterns from our components:
- Dialog submit: `<button [disabled]="!linkForm.valid">`
- Bulk actions: `<button [disabled]="!selection.selected.length">`
- Clear filters: `<button [disabled]="courses.filter.trim() === '' && tagFilter.value.length === 0">`
- Step progression: `<button [disabled]="stepNum > 0 && !step.isPreviousTestTaken">`

### Toolbars
List pages use the two shared toolbars in `shared/tables` instead of their own `mat-toolbar` rows, so every list switches at the same width (1000px):

- Main toolbar, `planet-list-toolbar`: project the back button and title, and pass the filters and search as `#listFilters` and `#listSearch` templates. Above 1000px they sit in one row; at 1000px and below the search opens on its own row and the filters in a bottom sheet. Pass `[activeFilters]`, one chip for each filter that isn't at its default, with a `clear` that restores that default, and bind `(clearFilters)` to the page's reset.
- Action toolbar, `planet-list-actions`: pass the actions as a `#listActions` template. It has the primary colour background. At 1000px and below it shows "N selected" once rows are ticked, with the actions in a ⋮ menu when the page passes one as `[menu]` and inline otherwise. Declare that `mat-menu` in the page with `mat-menu-item` buttons: a menu gets arrow-key navigation only for items declared inside it, so the `#listActions` buttons can't be reused there. A bar that keeps its controls inline at every width, like the survey results bar (summary, view toggle and Export menu), adds `class="list-actions-wrap"` so they wrap onto more rows on a phone instead of running off-screen.
- View switch, `planet-view-switch`: a band that switches between views of one page passes them as `[views]` (value, label, icon from the Material Icons font) with `[value]` and `(valueChange)`. Above 780px it is a toggle group in the band; on phones it becomes a floating button naming the current view, which opens the others as a speed dial and rises above the page's paginator. Add a view to the page's list rather than another toggle.

Search fields, in these toolbars or anywhere else, use `planet-search-field` from `shared/search`: the search icon sits inside the field, next to its clear button. Fields inside `planet-list-toolbar` reserve no space for hints, so they stay centred in the row.

The course, resource, team and meetup views and achievements draw their primary-colour band with `planet-view-actions` in `shared/ui`: project the title and pass `[edit]` and `[actions]` templates plus `[menu]`, the page's own `<mat-menu>`. Above 1000px both templates sit in the band; at 1000px and below the actions move into ⋮, and at 780px and below the edit controls too, so the page's menu lists its edit items only when `isMobile()`. Each menu item repeats its band button's condition, and a page whose menu can be empty passes `[hasMenu]` so ⋮ hides.

Give a band's title the `ellipsis-title` class: at 1000px and below it wraps to two lines before it ends in "…", and the band's buttons keep their width.

Other toolbars (forms and the remaining views) keep the older pattern: a white primary toolbar, then secondary toolbars with the `primary-color` class, white icons and text (`mat-icon`, `font-size-1`), and their actions in a ⋮ menu on tablets and phones.

Every ⋮ menu lists its actions as `mat-menu-item`s, each with an icon and a label, declared inside the page's `<mat-menu>`, since Material only gives arrow keys to items declared there; don't stamp the page's toolbar buttons into a menu. A click inside a menu closes it, so form fields don't belong in one either. The one exception for now is `planet-list-actions` above, which still stamps `#listActions` into its ⋮ until #10768 lands.

### Page Layouts
Full-height pages put `view-container view-full-height` inside `space-container`, which fills the space under the toolbars and scrolls when the content is taller. Add to it for these shapes:

- List page: add `view-table`, which keeps the paginator below a scrolling table.
- Form page: add `view-form`, with the `<form>` and then the row of buttons as its two children. The form scrolls and the buttons stay in view. Inside it, `form-spacing` lays the fields out in columns that fill the row. The submit button sits outside the form, so point it there with the button's `form` attribute.
- Detail page: include the `detail-columns` mixin on the element that holds the columns, with that page's column widths. They become one column at `$screen-sm`; pass another breakpoint as the second argument if the page needs it.

### Lists on phones and tablets
Up to `$screen-md`, a `mat-table` with the `card-mode` class shows each row as a full-width card (rules in `styles.scss`). On desktop it does the same, always in the phone layout, while the table itself is at most `$screen-sm` wide, as in a dialog or a narrow panel. Opt a list in by putting a role class on its cells, never by styling its columns for phones:

- `card-title` on exactly one cell; `card-select` on the selection column's header and row cells; `card-image` for an avatar column; `card-menu` for a ⋮ menu cell; `card-actions` for the action buttons, which become labelled text buttons.
- A list cover (teams, courses) is a 72px `<img class="list-cover" loading="lazy">` (56px on phones) in the `card-title` cell, at every width. In a `list-content-menu` cell it is the cell's first child, and `:has(> .list-cover)` gives that item a cover column beside the title, tags and description; items without a cover keep the plain layout. In phone cards the cover drops below the title, beside the tags and meta line, so the title row matches an uncovered card. In a plain title cell (teams) it sits before a `team-name-text` span holding the link and its labels, and only a heading with a cover becomes flex. Build its URL with `coverUrl` from `@shared/ui/cover`, passing the parent domain in parent views, since a Nation item's cover lives on the Nation.
- `card-value` for a number or amount that should be read down the list (a balance, a count): it sits in the row's last column, right-aligned, and the detail lines pack beside it. Use it for one to three values with short labels; that column takes up to half the row, so a long label squeezes the title and the detail lines on a phone.
- Every other cell is a detail line. Start it with `<span class="card-label" i18n>…</span>` using the column header's exact text, so translators get no new string. Put the label inside the same `@if` as its value, so a blank cell renders empty and is hidden. A value that explains itself, such as the date under a ledger row's title, may go without a label.
- From `$screen-sm` up, `card-actions` ends the title row instead of taking its own line, and the detail lines run across the width under the title line, unless the row has a `card-value` cell or sits in a `.card-table`.
- The header row becomes a strip of sort pills plus the select-all box; cells without `mat-sort-header` are hidden.
- `.min-width-table` keeps a wide desktop table at 1000px, scrolling inside its view; card mode cancels it up to `$screen-md`.
- The table is a size container, and a container's width never comes from its content, so a `card-mode` table has to be stretched by its parent (a block, or a stretched flex or grid item). As a shrink-to-fit item it collapses to zero width. It is also the containing block for absolutely positioned descendants, so open popovers through the CDK overlay, as Material's menus and tooltips do.
- Only tables whose columns are built from the data stay tables with sideways scrolling: the health exams table and the CSV preview. A short table that fits a phone as it is (the reports week comparison) stays a plain table.

### Loading Indicators
For consistent loading states across the application, follow these standards:

- For page-level or component-level loading:
  - Use `<planet-loading-spinner>` with a "Loading [resource]..." text
  - Example: `<planet-loading-spinner text="Loading courses..." i18n-text></planet-loading-spinner>`
  - Show it under `@if (isLoading)`, with an `@else` block for the loaded content

- For action-based loading (form submissions, data operations):
  - Use `DialogsLoadingService` to show a loading wheel
  - Start loading with `dialogsLoadingService.start()` in the click handler, before the request, so the wheel also takes a second click
  - Stop loading with `dialogsLoadingService.stop()` in both success and error cases
  - Always use within a `finalize()` operator in RxJS pipes to ensure loading stops
  - A `DialogsFormService` form starts the wheel before calling its `onSubmit`, so the handler only stops it, on every path including errors
  - `PdfService.download` holds the wheel itself until the PDF is saved or fails, so callers don't wrap it

- For clicks that open a dialog after a request (a session check or a fetch):
  - Wrap the opening in `DialogGuardService.open(key, ...)`, one key per action, so a second click while the request is pending opens nothing
  - When a service opens the dialog and hands back no `MatDialogRef` (such as `SyncService`'s password confirmation), use `DialogGuardService.run(key, ...)`, which holds the key until the whole flow ends
  - Writes still use the loading wheel: a key only blocks its own action, while the wheel blocks the whole page

- Loading state variables:
  - Initialize as `isLoading = true` when data fetching begins
  - Set to `false` when data loading completes

### Icons
When using icons in the application, follow these guidelines:

- Use Material icons (`mat-icon`) whenever possible
- Prefer opaque icons over transparent ones for better visibility
- Keep icon sizes consistent within similar UI elements
- Use icon colors that maintain sufficient contrast with the background
- For custom icons, ensure they match Material Design style guidelines

### Dialog Button Standards
When creating dialog boxes, follow these button placement rules:

- Primary action buttons (right side):
  - Submit/OK button should be rightmost
  - Use mat-raised-button with primary color
- Secondary action buttons (left side):
  - Cancel button should be immediately left of primary action
  - Additional actions (if any) go to left of Cancel
  - Use mat-button without color
- Labels:
  - Use "Cancel" and "Submit" for form dialogs
  - Use "Close" and "OK" for confirmation dialogs

### Login Dialog
Open the login dialog with `loginDialogConfig` from `login/login-dialog.component.ts`, so every entry point shares one dialog id and the blurred backdrop. The public survey's sign-up dialog takes only its `backdropClass`, so it is never mistaken for the login dialog. The blur is free where the browser draws with the GPU (every Android phone) but drops CPU-only computers to 5–10 fps while the dialog is open; removing the `.login-dialog-backdrop` rule in `styles.scss` turns it off everywhere.

### Text Size
Keep text at 12px (`0.75rem`) or larger, small uppercase labels and chips included: smaller text is hard to read on a phone.

### Text Capitalization
For consistency in our UI text, follow these capitalization and punctuation rules:

- Buttons, Headers, and Titles: 
  - Use Title Case (Capitalize Each Word)
  - Do not use periods
  - Example: "Submit Request", "User Profile", "Course Management"
- Messages and regular content: 
  - Use Sentence case (Only first letter capitalized)
  - Include periods at the end of complete sentences
  - Example: "Your request has been submitted.", "Please enter valid credentials."
  - Exception: Short status, placeholder, or label text doesn't need periods ("No results found", "Required field")

### Text Truncation
To maintain clean UI layouts and improve readability, follow these guidelines for truncating text:

- Use `TruncateTextPipe` in templates to truncate text dynamically.
- Use the `truncateText` utility function in TypeScript for programmatic truncation.
- Avoid hardcoded or redundant truncation logic.

### Form Fields and Error Messages
For consistency in forms across the application, follow these standards:

- Form Field Labels:
  - Use Title Case for field labels
  - Do not use colons after labels
- Placeholder Text:
  - Use Sentence case
  - Be concise and descriptive
- Error Messages:
  - Use Sentence case
  - End with a period
  - Be specific about the error
- When Errors Show:
  - Errors appear once a field is typed in or its form is submitted, never on blur. `MaterialModule` provides `ShowOnDirtyErrorStateMatcher` for this, so don't mark fields touched to reveal errors.
  - Save through `(ngSubmit)` so the form is marked submitted. A button outside the `<form>` uses `type="submit" form="<form id>"`, and a page with two form groups wraps them in one parent group.
  - Show messages with `<mat-error><planet-form-error-messages [control]="...">`, which follows the same rule, instead of hand-written `touched` checks.

### Form Validation Patterns
For form validation, refer to these standard validator implementations:

- Built-in validators: Angular's `Validators` class
- Custom validators: Found in `src/app/validators/custom-validators.ts`
  - Common use cases: time, date, password matching, link validation
- Async validators: Found in `src/app/validators/validator.service.ts`
  - Common use cases: unique field checking, password verification
