"""Draw the ten digits used in the menus. Needs `pip install fonttools`.

Pixelify Sans has a 5 that reads as an 8. These digits share its size, weight and baseline.
"""
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

DIGITS = {
    "0": "01110 11011 11011 11011 11011 11011 01110", "1": "00110 01110 00110 00110 00110 00110 01111",
    "2": "11110 00011 00011 01110 11000 11000 11111", "3": "11110 00011 00011 01110 00011 00011 11110",
    "4": "11011 11011 11011 11111 00011 00011 00011", "5": "11111 11000 11000 11110 00011 00011 11110",
    "6": "01110 11000 11000 11110 11011 11011 01110", "7": "11111 00011 00011 00110 00110 01100 01100",
    "8": "01110 11011 11011 01110 11011 11011 01110", "9": "01110 11011 11011 01111 00011 00011 01110",
}
PIXEL, LEFT, BOTTOM, WIDTH = 92, 60, -6, 580

def draw(rows):
    pen = TTGlyphPen(None)
    for y, row in enumerate(rows.split()):
        x = 0
        while x < len(row):
            end = x
            while end < len(row) and row[end] == "1":
                end += 1
            if end > x:
                x0, x1 = LEFT + x * PIXEL, LEFT + end * PIXEL
                y0, y1 = BOTTOM + (6 - y) * PIXEL, BOTTOM + (7 - y) * PIXEL
                pen.moveTo((x0, y0)); pen.lineTo((x0, y1)); pen.lineTo((x1, y1)); pen.lineTo((x1, y0)); pen.closePath()
            x = max(end, x + 1)
    return pen.glyph()

names = [".notdef"] + [f"digit{digit}" for digit in DIGITS]
font = FontBuilder(1000, isTTF=True)
font.setupGlyphOrder(names)
font.setupCharacterMap({ord(digit): f"digit{digit}" for digit in DIGITS})
font.setupGlyf({".notdef": TTGlyphPen(None).glyph(), **{f"digit{digit}": draw(rows) for digit, rows in DIGITS.items()}})
font.setupHorizontalMetrics({name: (WIDTH, 0 if name == ".notdef" else font.font["glyf"][name].xMin) for name in names})
font.setupHorizontalHeader(ascent=905, descent=-275)
font.setupNameTable({"familyName": "Tawny Digits", "styleName": "Regular"})
font.setupOS2(sTypoAscender=905, sTypoDescender=-275, usWinAscent=905, usWinDescent=275)
font.setupPost()
font.save("src/renderer/assets/digits.ttf")
