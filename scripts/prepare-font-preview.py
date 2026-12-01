"""Prepare local Code Next preview assets from the supplied Roman, Italic and Bold fonts."""
import argparse
from pathlib import Path
from shutil import copyfile

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

OUTPUT = Path(__file__).resolve().parents[1] / "work" / "font-preview"
WEIGHTS = {300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold",
           700: "Bold", 800: "ExtraBold", 900: "Black"}


def make_faces(variable_file, bold_file, style):
    with TTFont(variable_file) as source:
        names = source["name"]
        instances = {names.getDebugName(i.subfamilyNameID).removesuffix(" Italic"): i.coordinates
                     for i in source["fvar"].instances}
        if "Medium" not in instances:
            instances["Medium"] = {key: (value + instances["SemiBold"][key]) / 2
                                   for key, value in instances["Regular"].items()}
        for weight, name in WEIGHTS.items():
            face = (TTFont(bold_file) if (weight, style) == (700, "normal") else
                    instantiateVariableFont(source, instances[name], inplace=False))
            with face:
                face["OS/2"].usWeightClass = weight
                face.flavor = "woff2"
                path = OUTPUT / f"code-next-{weight}-{style}.woff2"
                face.save(path)
            if style == "normal" and weight in (400, 700):
                copyfile(path, OUTPUT / f"ticket-{weight}.woff2")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("roman", "italic", "bold"):
        parser.add_argument("--" + arg, type=Path, required=True)
    args = parser.parse_args()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    make_faces(args.roman, args.bold, "normal")
    make_faces(args.italic, args.bold, "italic")
