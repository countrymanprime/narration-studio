// Package visibletext is the host's one test for "this text draws something": a name made only of spaces, zero-width and direction
// marks or blank fillers is one nobody can see. src/studio/ui/src/visibleText.ts is the UI's copy.
package visibletext

import "unicode"

// BlankLooking are the characters that draw a blank, or only a placeholder box, trimmed at a name's ends but kept inside it: the
// Hangul fillers, the braille blank, the object replacement character, the musical null notehead (round 3, M2), the Tifinagh
// consonant joiner and the Khitan small script filler (round 4, N7).
var BlankLooking = map[rune]bool{0x115F: true, 0x1160: true, 0x3164: true, 0xFFA0: true, 0x2800: true, 0xFFFC: true, 0x1D159: true,
	0x2D7F: true, 0x16FE4: true}

// Ignorable reports Unicode's Default_Ignorable_Code_Point, which the unicode package has the parts of but not the property itself,
// derived as DerivedCoreProperties.txt derives it: Other_Default_Ignorable_Code_Point + Cf + Variation_Selector - White_Space -
// FFF9..FFFB (interlinear annotation) - 13430..1343F (Egyptian hieroglyph format controls) - Prepended_Concatenation_Mark. A
// renderer draws none of these when it has no glyph for them (round 4, N7). chain-names.json lists the ranges for the mock.
func Ignorable(r rune) bool {
	if unicode.Is(unicode.White_Space, r) || (r >= 0xFFF9 && r <= 0xFFFB) || (r >= 0x13430 && r <= 0x1343F) ||
		unicode.Is(unicode.Prepended_Concatenation_Mark, r) {
		return false
	}
	return unicode.Is(unicode.Other_Default_Ignorable_Code_Point, r) || unicode.Is(unicode.Cf, r) || unicode.Is(unicode.Variation_Selector, r)
}

// EdgeBlank reports a character trimmed from a name's ends: a space, a default-ignorable or blank-looking character, or a
// private-use one, which has no agreed glyph. A combining mark at the end is kept: it draws on the letter before it.
func EdgeBlank(r rune) bool {
	return unicode.IsSpace(r) || Ignorable(r) || BlankLooking[r] || unicode.Is(unicode.Co, r)
}

// Readable reports whether a name has something a narrator can read: a letter, number, punctuation mark or symbol that is neither
// default-ignorable nor blank-looking. A lone combining mark, a variation selector or a private-use character is not (qa round 2 on
// #2932, N2).
func Readable(name string) bool {
	for _, r := range name {
		if (unicode.IsLetter(r) || unicode.IsNumber(r) || unicode.IsPunct(r) || unicode.IsSymbol(r)) && !BlankLooking[r] && !Ignorable(r) {
			return true
		}
	}
	return false
}
