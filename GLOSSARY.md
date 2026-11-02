# Schrijver

Schrijver is a writing workspace for manuscripts and their associated notes.

## Language

**Manuscript**:
A work of writing together with its associated notes. Its identity is independent of its filename or storage location.
_Avoid_: Project, document when referring to the whole work

**Note**:
A manuscript note or an annotation.
_Avoid_: Writer's note

**Manuscript note**:
A note about the manuscript as a whole, without an attachment to a particular passage.
_Avoid_: Annotation when no passage is attached

**Annotation**:
A note about a quoted passage in a manuscript. Its attachment to text is independent of whether the note is resolved.

**Orphaned annotation**:
An annotation whose passage can no longer be located in the current manuscript. It retains its captured passage and remains an annotation.
_Avoid_: Manuscript note when an annotation loses its attachment

**Text anchor**:
A remembered passage used to attach an annotation to a manuscript. Its remembered location may no longer match the current text.
_Avoid_: Current selection when referring to the remembered passage

**Resolved passage**:
A passage located in the current manuscript from an annotation's text anchor. It must be located again when edits invalidate that location.

**Save snapshot**:
A fixed version of a manuscript used for one save attempt. Edits made while that attempt runs belong to a later version.

**Recovery copy**:
A locally retained manuscript and its navigation context used to restore work after an interruption. Its availability does not mean the manuscript has been saved to its files.

**File baseline**:
A known version of a manuscript's files from which work started or which was fully saved. It provides evidence for reconnecting recovered work to those files.

**Recovery conflict**:
A competing change to the shared recovery copy from another tab. Resolving it chooses which work to retain in that shared copy.
