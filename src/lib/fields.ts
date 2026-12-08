// Field descriptors: the one contract between the site's editable data files (src/data/*.json) and the
// admin panel's forms (/admin). Each editable file declares its fields here-style; the panel renders a
// form from them, so adding a field to a page means adding it to the JSON and to its descriptor.
//
// Value shapes, by field type:
//   text, textarea, url, email, tel, date (YYYY-MM-DD), time (HH:MM, 24h), number  -> string (number -> number)
//   richtext  -> sanitized HTML string limited to <p> <h2> <h3> <strong> <em> <a href> <ul> <ol> <li> <br>
//   select    -> string (one of options[].value)
//   checkbox  -> boolean
//   image     -> ImageValue | null
//   images    -> ImageValue[]           (drag to reorder in the panel)
//   pdf       -> string | null          (path under /public, e.g. "/press/alone-together-2026.pdf")
//   strings   -> string[]               (drag to reorder)
//   list      -> object[] shaped by `fields` (drag to reorder)
//   group     -> object shaped by `fields`
//   hours     -> Hours (see src/lib/hours.ts)

/** `src`: a path under src/assets (e.g. "rent/room-beams.jpg"), optimized at build time; or a path
 *  starting with "/" for a file in /public, served as is. `alt` is required whenever `src` is set. */
export interface ImageValue {
  src: string;
  alt: string;
  /** Optional layout hint some galleries use (e.g. the Rent photo grid: "wide", "tall", "wide tall"). */
  size?: string;
  /** Optional credit line shown under the picture (show pages): "Artist, *Title*, year, medium, size". */
  caption?: string;
}

interface Base {
  key: string;
  label: string;
  /** One plain sentence shown under the label. */
  help?: string;
  required?: boolean;
}

export type Field =
  | (Base & { type: 'text' | 'textarea' | 'richtext' | 'url' | 'email' | 'tel' | 'date' | 'time' | 'number'; placeholder?: string })
  | (Base & { type: 'select'; options: { value: string; label: string }[] })
  | (Base & { type: 'checkbox' })
  | (Base & { type: 'image' | 'images'; /** also ask for a caption (credit line) */ captions?: boolean })
  | (Base & { type: 'pdf' | 'hours' })
  | (Base & { type: 'strings'; itemLabel: string })
  | (Base & { type: 'list'; itemLabel: string; fields: Field[]; /** key of the field shown as each item's title */ summary?: string })
  | (Base & { type: 'group'; fields: Field[] });

/** A section of a page's form, shown as one card with a heading. */
export interface FieldSection {
  title: string;
  help?: string;
  fields: Field[];
}

/** One editable data file. */
export interface EditableFile {
  /** Stable id used in admin URLs, e.g. "home", "about", "gallery". */
  id: string;
  /** Plain name shown in the panel, e.g. "Home page". */
  title: string;
  /** Repository path of the JSON file, e.g. "src/data/pages/home.json". */
  path: string;
  /** Public page it appears on, for "View on website" and Preview, e.g. "/" or "/about". */
  url: string;
  sections: FieldSection[];
}
