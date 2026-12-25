# Toolbar

Storybook title: `Primitives/Toolbar`. Source: `src/components/primitives/Toolbar.tsx`.

![Toolbar, Booth Command Bar, light theme](../images/toolbar.webp)

`ToolbarButton` passes on what a trigger wraps around it (a `Menu`'s ref, ARIA and keys), so `<Menu render={<ToolbarButton render={<IconButton …/>} />}>` is one button.

## Stories

- Booth Command Bar
- With An Icon Only Button
- Vertical Rail
- With A Disabled Command
- Arrows Home And End Move Focus
- Flush Segmented Bar
- Is Named As A Toolbar

## Used by

- `src/components/booth/CompanionShell.tsx`
- `src/components/engine/DawToolsMenu.tsx`
- `src/components/script/page/tools/select/KindMenu.tsx`
- `src/components/script/page/tools/select/MarkMenu.tsx`
- `src/components/script/page/tools/select/SelectionTool.tsx`
