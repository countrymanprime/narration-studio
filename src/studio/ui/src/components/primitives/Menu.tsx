import { Menu as BaseMenu } from '@base-ui/react/menu';
import { useId, useRef, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { ignoreChordPress } from './chordKeys';
import { useMenuContainer } from './menuContainer';
import { POPUP_MOTION_CLASSES } from './overlayMotion';
import { useLeaving } from './useLeaving';

export type MenuItem = {
  key: string;
  label: string;
  // Drawn before the label (a colour dot, an icon).
  leading?: ReactNode;
  // Drawn muted at the end of the row (a count).
  trailing?: ReactNode;
  // In a section that chooses, whether this item is chosen.
  checked?: boolean;
  // Why the item cannot be chosen now. The item stays in the menu, off (`aria-disabled`, still reachable by keyboard), with this sentence
  // under its label; a press does nothing and the menu stays open. Only for a plain item (a section that chooses has none).
  disabledReason?: string;
  onSelect: () => void;
};

// A heading over its items. `many` makes the items checkboxes (menuitemcheckbox), `one` radios (menuitemradio); choosing one calls its
// `onSelect` and keeps the menu open, so several choices can be made in one visit, unless `closeOnSelect` (a sort order: one choice and done).
// Without `select` the items are plain and close the menu.
export type MenuSection = { key: string; label?: string; select?: 'many' | 'one'; items: MenuItem[]; closeOnSelect?: boolean };

const ITEM_CLASS =
  'flex w-full cursor-pointer items-center gap-2 rounded-[0.3rem] px-[0.55rem] py-[0.45rem] text-left text-[0.82rem] outline-none data-[highlighted]:bg-[var(--surface-2)]';

/** The mark of a checkbox or radio item: a box (or a circle) filled with the accent when chosen. */
function Mark({ round, checked }: { round: boolean; checked: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid size-3.5 flex-none place-items-center border ${round ? 'rounded-full' : 'rounded-[0.2rem]'} ${checked ? 'border-[var(--accent)] bg-[var(--accent)]' : 'border-[var(--line-strong)]'}`}
    >
      {checked && (
        <span
          className={`bg-[var(--surface)] ${round ? 'size-1.5 rounded-full' : 'h-1.5 w-1 -translate-y-px rotate-45 border-r-2 border-b-2 border-[var(--surface)] bg-transparent'}`}
        />
      )}
    </span>
  );
}

function ItemBody({ item, mark }: { item: MenuItem; mark?: 'box' | 'round' }) {
  return (
    <>
      {mark && <Mark round={mark === 'round'} checked={item.checked === true} />}
      {item.leading}
      <span className="min-w-0 flex-1 truncate" title={item.label}>
        {item.label}
      </span>
      {item.trailing !== undefined && (
        <span className="text-[var(--text-muted)] tabular-nums">
          {/* Read as "Place, 96", not "Place96". */}
          <span className="sr-only">, </span>
          {item.trailing}
        </span>
      )}
    </>
  );
}

// A plain item. With a `disabledReason` it is drawn muted and answers a press with nothing, and the reason is its description.
function PlainItem({ item, leaving }: { item: MenuItem; leaving: boolean }) {
  const reasonId = useId();
  if (item.disabledReason === undefined)
    return (
      <BaseMenu.Item onClick={item.onSelect} onKeyDown={ignoreChordPress} disabled={leaving} className={ITEM_CLASS}>
        <ItemBody item={item} />
      </BaseMenu.Item>
    );
  return (
    <BaseMenu.Item
      closeOnClick={false}
      disabled
      aria-describedby={reasonId}
      className={`${ITEM_CLASS} cursor-default flex-col items-stretch gap-0.5 text-[var(--text-muted)]`}
    >
      <span className="flex w-full items-center gap-2">
        <ItemBody item={item} />
      </span>
      <span id={reasonId} className="text-[0.74rem] leading-snug [overflow-wrap:anywhere] whitespace-normal">
        {item.disabledReason}
      </span>
    </BaseMenu.Item>
  );
}

function Section({ section, first, leaving }: { section: MenuSection; first: boolean; leaving: boolean }) {
  const heading = section.label && (
    <BaseMenu.GroupLabel className="px-[0.55rem] pt-[0.35rem] pb-[0.2rem] text-[0.7rem] font-semibold tracking-[0.06em] text-[var(--text-muted)] uppercase">
      {section.label}
    </BaseMenu.GroupLabel>
  );
  const separator = first ? null : <BaseMenu.Separator className="mx-[0.35rem] my-[0.3rem] border-t border-[var(--line-strong)]" />;
  if (section.select === 'one')
    return (
      <>
        {separator}
        <BaseMenu.RadioGroup
          value={section.items.find((item) => item.checked)?.key ?? null}
          onValueChange={(key: string) => section.items.find((item) => item.key === key)?.onSelect()}
        >
          {heading}
          {section.items.map((item) => (
            <BaseMenu.RadioItem
              key={item.key}
              value={item.key}
              disabled={leaving}
              onKeyDown={ignoreChordPress}
              closeOnClick={section.closeOnSelect === true}
              className={ITEM_CLASS}
            >
              <ItemBody item={item} mark="round" />
            </BaseMenu.RadioItem>
          ))}
        </BaseMenu.RadioGroup>
      </>
    );
  return (
    <>
      {separator}
      <BaseMenu.Group>
        {heading}
        {section.items.map((item) =>
          section.select === 'many' ? (
            <BaseMenu.CheckboxItem
              key={item.key}
              checked={item.checked === true}
              disabled={leaving}
              onKeyDown={ignoreChordPress}
              onCheckedChange={item.onSelect}
              closeOnClick={section.closeOnSelect === true}
              className={ITEM_CLASS}
            >
              <ItemBody item={item} mark="box" />
            </BaseMenu.CheckboxItem>
          ) : (
            <PlainItem key={item.key} item={item} leaving={leaving} />
          ),
        )}
      </BaseMenu.Group>
    </>
  );
}

// A menu button: the trigger (its content is `children`) opens a menu of items. Base UI supplies what the hand-rolled
// `role="menu"` lacked: arrow keys, Home and End, typeahead, Enter and Space, Escape, `aria-haspopup`/`aria-expanded`, and
// focus returning to the button. Choosing an item calls its `onSelect` and closes the menu. The trigger keeps the caller's
// look (`triggerClassName`, `triggerStyle`); the popup sits between the slide-over and the dialogs.
export function Menu({
  items = [],
  sections,
  disabled,
  pageMenu = false,
  onOpenChange,
  finalFocus,
  label,
  triggerClassName,
  triggerStyle,
  render,
  onClosed,
  children,
}: {
  items?: MenuItem[];
  // Headed groups of items, drawn after `items` (a filter menu: one section per thing it filters by). The popup widens to hold them.
  sections?: MenuSection[];
  disabled?: boolean;
  // A menu opened from a page's own header, not from inside a dialog or a slide-over: it is modal (the page behind is inert while it shows, a press outside closes
  // it). The default menu is not modal. Either is drawn in the `<main>` its trigger is in (`useMenuContainer`).
  pageMenu?: boolean;
  // Told when the menu opens or closes, for a caller that reads what the menu shows only once it is wanted (the DAW tools menu).
  onOpenChange?: (open: boolean) => void;
  // Asked as the menu closes: false leaves focus alone, for a choice that takes the trigger away and puts focus somewhere of its own. True
  // gives it back to the trigger (Escape, a press on nothing), but never from another control the narrator has moved to.
  finalFocus?: () => HTMLElement | boolean;
  // An accessible name for the trigger, for an icon-only trigger whose `children` carries no text of its own. Ignored
  // when `render` is given: that element owns its own accessible name (an `IconButton`'s `label`).
  label?: string;
  triggerClassName?: string;
  triggerStyle?: CSSProperties;
  // Renders the trigger as another component instead of a plain button, the same pattern as `TooltipTarget` - pass
  // `<IconButton label="..." />` for an icon-only trigger instead of pasting the icon-button look here.
  render?: ReactElement;
  // Told once the menu has closed and given focus back, for a choice that removes the menu's own trigger.
  onClosed?: () => void;
  children: ReactNode;
}) {
  const { triggerRef, container, place } = useMenuContainer();
  // Its items take no press while it leaves (`useLeaving`).
  const [leaving, track] = useLeaving();
  const popup = useRef<HTMLDivElement>(null);
  // Base UI takes a function as a request to move focus, even off a control pressed meanwhile: so it is moved only from the menu or nowhere.
  const handBack = () => {
    const at = document.activeElement;
    const to = finalFocus!();
    return at === null || at === document.body || popup.current?.contains(at) === true ? to : false;
  };
  return (
    // Not modal unless it is a page menu: the page behind stays scrollable and clickable, as with the menu this replaced (a press outside closes it).
    <BaseMenu.Root
      modal={pageMenu}
      onOpenChangeComplete={(isOpen) => {
        // After the focus return Base UI queues as the popup unmounts.
        if (!isOpen && onClosed) setTimeout(onClosed);
      }}
      onOpenChange={(isOpen) => {
        if (isOpen) place();
        track(isOpen);
        onOpenChange?.(isOpen);
      }}
    >
      <BaseMenu.Trigger
        ref={triggerRef}
        disabled={disabled}
        {...(render ? { render } : { 'aria-label': label, className: triggerClassName, style: triggerStyle })}
      >
        {children}
      </BaseMenu.Trigger>
      <BaseMenu.Portal container={container}>
        <BaseMenu.Positioner side="bottom" align="start" sideOffset={6} collisionPadding={8} className="z-[var(--z-popover)]">
          <BaseMenu.Popup
            ref={popup}
            finalFocus={finalFocus && handBack}
            className={`max-h-[var(--available-height)] ${sections ? 'w-60' : 'w-44'} overflow-y-auto rounded-[0.4rem] border border-[var(--line-strong)] bg-[var(--surface)] p-[0.35rem] shadow-[var(--shadow-lg)] outline-none ${POPUP_MOTION_CLASSES}`}
          >
            {items.map((item) =>
              item.disabledReason !== undefined ? (
                <PlainItem key={item.key} item={item} leaving={leaving} />
              ) : (
                <BaseMenu.Item key={item.key} onClick={item.onSelect} onKeyDown={ignoreChordPress} disabled={leaving} className={ITEM_CLASS}>
                  {item.leading}
                  {item.label}
                </BaseMenu.Item>
              ),
            )}
            {sections?.map((section, index) => (
              <Section key={section.key} section={section} first={index === 0 && items.length === 0} leaving={leaving} />
            ))}
          </BaseMenu.Popup>
        </BaseMenu.Positioner>
      </BaseMenu.Portal>
    </BaseMenu.Root>
  );
}
