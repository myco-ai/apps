# Function plotter

Enter one expression for `y = f(x)`. Numbers (including decimal and scientific
notation), `x`, parameters `a`, `b`, `c`, constants `pi` and `e`, parentheses,
unary signs and `+ - * / ^` are supported. Write explicit multiplication
(`2*x`), use a decimal point, and omit `y=`. Powers associate to the right
and bind before a leading minus. Functions take exactly one argument in
parentheses: `sin cos tan abs sqrt ln log exp`. Trig uses radians, `ln` is
natural log, and `log` is base 10. Expressions are at most 240 characters,
120 tokens and 24 levels of recursion. The plot is a numerical preview.
Undefined and nonfinite samples are omitted, and a sampling heuristic avoids
drawing most jumps as lines. Table values are rounded; the table moves and
changes spacing with the visible horizontal range.

A person may drag to pan, use the arrow keys on the chart, and use the wheel
or zoom buttons to zoom. Local saves remember the expression, parameter values,
name, current explanation and viewport. They are
limited to 30 per page, account and device. PNG export includes the current
viewport, equation and parameter values.


On hosts with the existing page-to-agent bridge, the request button sends a
task through the host's approval flow. Otherwise, ask in the linked chat and
include this page's link. The app itself does not call a model provider.

## Create an experiment

Write one new `experiments` record only when asked. Read existing records first
and avoid overwriting another experiment. Start with a simple hypothesis,
provide sensible initial values for all three parameters in [-10, 10], and
include a short explanation in the user's language. Explain which slider to
move, what to look for in the curve and the table, and why it happens. Choose an
expression compatible with the grammar above. Use a title of 1–80 characters and
plain-text explanation up to 2,000 characters. Example:

    myco page data list --page <page-id> --collection experiments
    myco page data put --page <page-id> --collection experiments --id wave-amplitude --if-version 0 --json '{"title":"Stretch a wave","expression":"a*sin(x)+c","a":2,"b":1,"c":0,"explanation":"Hold c at zero and increase a. At x = π/2, sin(x) is 1, so the peak rises with a; the zeros at multiples of π stay put."}'

Use unique record IDs made of letters, numbers, hyphens and underscores.
A write replaces the whole record. To revise a record after approval, fetch its
current full content and version, then use that version as the write precondition.
The app checks expressions before displaying shared experiments and treats
explanations as text. Shared records do not access a person's local saves.
No implicit, polar, 3D, symbolic algebra or arbitrary code is accepted.
