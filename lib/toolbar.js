const { AnimationFrame, CompositeDisposable, Disposable, Emitter } = require("lumine");

const ICON_SIZES = ["12px", "14px", "16px", "18px", "21px", "24px", "28px", "32px"];
const POSITIONS = ["Top", "Right", "Bottom", "Left"];
const ICONSET_STYLESHEETS = {
  devicon: "devicon/devicon.css",
  fi: "foundation/foundation-icons.css",
  icomoon: "icomoon/icomoon.css",
  ion: "ionicons/ionicons.css",
  mdi: "mdi/materialdesignicons.css",
};

let iconsetStyles = new Map();

function ensureIconsetStyle(iconset) {
  const stylesheet = iconset.startsWith("fa")
    ? "font-awesome/font-awesome.css"
    : ICONSET_STYLESHEETS[iconset];
  if (!stylesheet || iconsetStyles.has(stylesheet)) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = `lumine://toolbar/iconsets/${stylesheet}`;
  document.head.appendChild(link);
  iconsetStyles.set(stylesheet, link);
}

function removeIconsetStyles(styles) {
  for (const link of styles.values()) link.remove();
  styles.clear();
}

class ToolbarItem {
  constructor(options, group, retired = false) {
    if (options?.element?.nodeType !== 1 || !options.element.ownerDocument) {
      throw new TypeError("Toolbar items require an HTMLElement");
    }
    this.element = retired ? null : options.element;
    this.priority = options.priority;
    this.group = group;
  }

  destroy() {
    if (!this.element) return;
    const element = this.element;
    const owner = this.owner;
    this.owner = null;
    this.element = null;
    owner?.forgetItem(this, element);
    element.remove();
  }
}

class ToolbarButton extends ToolbarItem {
  constructor(options, group, retired = false) {
    if (!options || options.callback == null) {
      throw new TypeError("Toolbar buttons require a callback");
    }
    super(
      { element: document.createElement("button"), priority: options.priority },
      group,
      retired,
    );
    this.options = options;
    this.enabled = true;
    this.subscriptions = new CompositeDisposable();
    if (retired) return;
    this.element.type = "button";
    this.classNames = ["btn", "btn-default", "toolbar-button"];
    if (this.priority < 0) this.classNames.push("toolbar-item-align-end");
    this.addIcon();
    this.addText();
    this.addTooltip();
    this.setStyle("color", options.color);
    this.setStyle("background", options.background);
    this.addClasses();
    this.onMouseDown = (event) => event.preventDefault();
    this.onClick = (event) => this.handleClick(event);
    this.element.addEventListener("mousedown", this.onMouseDown);
    this.element.addEventListener("click", this.onClick);
  }

  addIcon() {
    const { icon, iconset } = this.options;
    if (!icon) return;
    if (!this.options.text) {
      const tooltip = this.options.tooltip;
      const title = typeof tooltip === "string" ? tooltip : tooltip?.title;
      const command = this.options.callback;
      const defaultLabel = typeof command === "string" ? command.split(":").at(-1) : icon;
      this.element.setAttribute(
        "aria-label",
        this.options.ariaLabel ||
          (typeof title === "string" && !tooltip?.html ? title : defaultLabel.replaceAll("-", " ")),
      );
    }
    if (!iconset) this.classNames.push(`icon-${icon}`);
    else {
      ensureIconsetStyle(iconset);
      if (iconset.startsWith("fa")) this.classNames.push(iconset, `fa-${icon}`);
      else this.classNames.push(iconset, `${iconset}-${icon}`);
    }
  }

  addText() {
    if (!this.options.text) return;
    if (this.options.html) this.element.innerHTML = this.options.text;
    else this.element.textContent = this.options.text;
  }

  addTooltip() {
    if (!this.options.tooltip) return;
    const tooltip =
      typeof this.options.tooltip === "string"
        ? { title: this.options.tooltip }
        : { ...this.options.tooltip };
    if (!Object.hasOwn(tooltip, "placement")) tooltip.placement = tooltipPlacement();
    if (!Object.hasOwn(tooltip, "keyBindingCommand") && typeof this.options.callback === "string") {
      tooltip.keyBindingCommand = this.options.callback;
    }
    this.subscriptions.add(lumine.tooltips.add(this.element, tooltip));
  }

  setStyle(property, value) {
    if (value) this.element.style[property] = value;
  }

  addClasses() {
    if (Array.isArray(this.options.class)) this.classNames.push(...this.options.class);
    else if (this.options.class) this.classNames.push(this.options.class);
    this.element.classList.add(...this.classNames);
  }

  setEnabled(enabled) {
    if (!this.element) return;
    this.enabled = Boolean(enabled);
    this.element.disabled = !this.enabled;
    this.element.classList.toggle("disabled", !this.enabled);
  }

  setSelected(selected) {
    if (!this.element) return;
    this.element.classList.toggle("selected", Boolean(selected));
  }

  getSelected() {
    return this.element?.classList.contains("selected") ?? false;
  }

  handleClick(event) {
    if (this.enabled) this.executeCallback(event);
    event.preventDefault();
    event.stopPropagation();
  }

  executeCallback(event) {
    let callback = this.options.callback;
    if (callback && typeof callback === "object" && !Array.isArray(callback)) {
      callback = callbackForModifiers(callback, event);
    }
    const callbacks = Array.isArray(callback) ? callback : [callback];
    const workspaceElement = lumine.views.getView(lumine.workspace);
    const target = workspaceElement.contains(document.activeElement)
      ? document.activeElement
      : workspaceElement;

    for (const action of callbacks) {
      if (typeof action === "string") lumine.commands.dispatch(target, action);
      else if (typeof action === "function") action.call(this, this.options.data, target);
    }
  }

  destroy() {
    if (!this.element) return;
    const element = this.element;
    this.subscriptions.dispose();
    element.removeEventListener("mousedown", this.onMouseDown);
    element.removeEventListener("click", this.onClick);
    super.destroy();
  }
}

class ToolbarSpacer extends ToolbarItem {
  constructor(options = {}, group, retired = false) {
    super({ element: document.createElement("hr"), priority: options.priority }, group, retired);
    if (retired) return;
    this.element.classList.add("toolbar-spacer");
    if (this.priority < 0) this.element.classList.add("toolbar-item-align-end");
  }
}

class ToolbarManager {
  constructor(group, view) {
    if (typeof group !== "string" || group.length === 0) {
      throw new TypeError("Toolbar groups require a non-empty name");
    }
    this.group = group;
    this.view = view;
  }

  addItem(options) {
    const retired = !this.view || this.view.destroyed;
    const item = new ToolbarItem(options, this.group, retired);
    return retired ? item : this.view.addItem(item);
  }

  addButton(options) {
    const retired = !this.view || this.view.destroyed;
    const item = new ToolbarButton(options, this.group, retired);
    return retired ? item : this.view.addItem(item);
  }

  addSpacer(options) {
    const retired = !this.view || this.view.destroyed;
    const item = new ToolbarSpacer(options, this.group, retired);
    return retired ? item : this.view.addItem(item);
  }

  removeItems() {
    if (!this.view || this.view.destroyed) return;
    for (const item of this.view.items.filter((candidate) => candidate.group === this.group)) {
      this.view.removeItem(item);
    }
  }

  onDidDestroy(callback) {
    if (!this.view || this.view.destroyed) return new Disposable();
    return this.view.emitter.on("did-destroy", callback);
  }
}

class ToolbarView {
  constructor() {
    this.element = document.createElement("div");
    this.element.className = "toolbar native-key-bindings";
    this.element.tabIndex = -1;
    this.items = [];
    this.emitter = new Emitter();
    this.gutterFrame = new AnimationFrame();
    this.gutterWindow = null;
    this.onGutterChange = () => this.drawGutter();
    this.paintGutter = () => this.updateGutter();

    this.subscriptions = new CompositeDisposable(
      this.gutterFrame,
      lumine.config.observe("toolbar.iconSize", (value) => this.updateSize(value)),
      lumine.config.onDidChange("toolbar.position", () => this.refresh()),
      lumine.config.onDidChange("toolbar.fullWidth", () => {
        if (this.element.classList.contains("toolbar-horizontal")) this.refresh();
      }),
      lumine.config.observe("toolbar.useGutter", (enabled) => {
        this.useGutter = enabled;
        this.drawGutter();
      }),
      lumine.config.onDidChange("toolbar.visible", ({ newValue }) =>
        newValue ? this.show() : this.hide(),
      ),
    );

    if (lumine.config.get("toolbar.visible")) this.show();
  }

  addItem(item) {
    if (this.destroyed) {
      item.destroy();
      return item;
    }
    item.owner = this;
    item.priority = this.calculatePriority(item);
    item.element.dataset.group = item.group;
    item.element.dataset.priority = String(item.priority);
    let index = this.items.findIndex((candidate) => candidate.priority > item.priority);
    if (index === -1) index = this.items.length;
    const nextItem = this.items[index];
    this.items.splice(index, 0, item);
    this.element.insertBefore(item.element, nextItem?.element ?? null);
    if (item.element) this.gutterObserver?.observe(item.element, { box: "border-box" });
    if (!this.panel && lumine.config.get("toolbar.visible")) this.show();
    else this.drawGutter();
    return item;
  }

  removeItem(item) {
    if (!this.items.includes(item)) return false;
    item.destroy();
    return true;
  }

  forgetItem(item, element) {
    const index = this.items.indexOf(item);
    if (index === -1) return;
    this.gutterObserver?.unobserve(element);
    this.items.splice(index, 1);
    if (!this.destroyed) {
      if (!this.hasContent()) this.hide();
      else this.drawGutter();
    }
  }

  hasContent() {
    return this.items.some((item) => !(item instanceof ToolbarSpacer));
  }

  calculatePriority(item) {
    if (Number.isFinite(Number(item.priority))) return Number(item.priority);
    const previousGroup = this.items.filter((candidate) => candidate.group !== item.group).at(-1);
    return previousGroup ? previousGroup.priority + 1 : 50;
  }

  updateSize(size) {
    for (const value of ICON_SIZES) this.element.classList.remove(`toolbar-${value}`);
    this.element.classList.add(`toolbar-${ICON_SIZES.includes(size) ? size : "24px"}`);
    this.drawGutter();
  }

  setPosition(position) {
    if (!POSITIONS.includes(position))
      throw new RangeError(`Unsupported toolbar position: ${position}`);
    lumine.config.set("toolbar.position", position);
  }

  createPanel(position) {
    const options = { item: this.element, priority: 50 };
    const fullWidth = lumine.config.get("toolbar.fullWidth");
    if (position === "Top") {
      return fullWidth
        ? lumine.workspace.addHeaderPanel(options)
        : lumine.workspace.addTopPanel(options);
    }
    if (position === "Right") return lumine.workspace.addRightPanel(options);
    if (position === "Bottom") {
      return fullWidth
        ? lumine.workspace.addFooterPanel(options)
        : lumine.workspace.addBottomPanel(options);
    }
    return lumine.workspace.addLeftPanel(options);
  }

  show() {
    this.hide();
    if (this.destroyed || this.panel || !this.hasContent()) return;
    const position = POSITIONS.includes(lumine.config.get("toolbar.position"))
      ? lumine.config.get("toolbar.position")
      : "Left";
    this.element.classList.remove(
      "toolbar-top",
      "toolbar-right",
      "toolbar-bottom",
      "toolbar-left",
      "toolbar-horizontal",
      "toolbar-vertical",
    );
    this.element.classList.add(`toolbar-${position.toLowerCase()}`);
    this.element.classList.add(
      position === "Top" || position === "Bottom" ? "toolbar-horizontal" : "toolbar-vertical",
    );
    // Panel registration can synchronously hide, replace or destroy the view.
    const panel = this.createPanel(position);
    if (
      this.destroyed ||
      this.panel ||
      !this.hasContent() ||
      !lumine.config.get("toolbar.visible")
    ) {
      panel.destroy();
      return;
    }
    this.panel = panel;
    this.updateSize(lumine.config.get("toolbar.iconSize"));
  }

  hide() {
    const panel = this.panel;
    this.panel = null;
    this.drawGutter();
    panel?.destroy();
    if (!this.panel) this.element.remove();
  }

  refresh() {
    if (lumine.config.get("toolbar.visible")) this.show();
  }

  toggle() {
    lumine.config.set("toolbar.visible", !lumine.config.get("toolbar.visible"));
  }

  drawGutter() {
    const owner = this.panel && this.useGutter ? this.element.ownerDocument.defaultView : null;
    if (owner !== this.gutterWindow) {
      this.gutterObserver?.disconnect();
      this.gutterObserver = null;
      this.gutterWindow = owner;
      if (owner) {
        // Docks and contributed controls can resize without a window event.
        // Read their final extent together, before the next paint.
        this.gutterObserver = new owner.ResizeObserver((_entries, observer) => {
          if (observer === this.gutterObserver) this.updateGutter();
        });
        this.gutterObserver.observe(this.element);
        for (const item of this.items) {
          this.gutterObserver.observe(item.element, { box: "border-box" });
        }
        this.element.addEventListener("scroll", this.onGutterChange, { passive: true });
      } else {
        this.element.removeEventListener("scroll", this.onGutterChange);
        this.element.classList.remove("gutter-start", "gutter-end");
      }
    }
    this.gutterFrame.schedule(owner, this.paintGutter);
  }

  updateGutter() {
    const vertical = this.element.classList.contains("toolbar-vertical");
    const rtl = !vertical && this.gutterWindow.getComputedStyle(this.element).direction === "rtl";
    const offset = vertical ? this.element.scrollTop : Math.abs(this.element.scrollLeft);
    const visible = vertical ? this.element.clientHeight : this.element.clientWidth;
    const total = vertical ? this.element.scrollHeight : this.element.scrollWidth;
    const before = offset > 0.5;
    const after = total - visible - offset > 0.5;
    this.element.classList.toggle("gutter-start", rtl ? after : before);
    this.element.classList.toggle("gutter-end", rtl ? before : after);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const item of this.items.slice()) item.destroy();
    this.items = [];
    this.subscriptions.dispose();
    this.hide();
    this.emitter.emit("did-destroy");
    this.emitter.dispose();
  }
}

function callbackForModifiers(callbacks, { altKey, ctrlKey, shiftKey }) {
  const active = new Set([
    ...(altKey ? ["alt"] : []),
    ...(ctrlKey ? ["ctrl"] : []),
    ...(shiftKey ? ["shift"] : []),
  ]);
  for (const [combination, callback] of Object.entries(callbacks)) {
    if (!combination && active.size === 0) return callback;
    const expected = new Set(
      combination
        .toLowerCase()
        .split(/[^a-z]+/)
        .filter(Boolean),
    );
    if (expected.size === active.size && [...expected].every((key) => active.has(key)))
      return callback;
  }
  return callbacks[""];
}

function tooltipPlacement() {
  return { Top: "bottom", Right: "left", Bottom: "top", Left: "right" }[
    lumine.config.get("toolbar.position")
  ];
}

module.exports = {
  provideBackgroundTips() {
    return {
      packageName: "toolbar",
      tips: ["You can show or hide the toolbar with {{ 'toolbar:toggle' | keystroke }}"],
    };
  },

  view: null,
  subscriptions: null,
  activationGeneration: 0,

  activate() {
    this.view = null;
    const generation = ++this.activationGeneration;
    this.subscriptions = new CompositeDisposable(
      lumine.commands.add("lumine-workspace", {
        "toolbar:toggle": () => this.ensureView().toggle(),
        "toolbar:position-top": {
          description: "Put the toolbar along the top of the window.",
          type: "radio",
          checked: () => lumine.config.get("toolbar.position") === "Top",
          didDispatch: () => this.ensureView().setPosition("Top"),
        },
        "toolbar:position-right": {
          description: "Put the toolbar down the right of the window.",
          type: "radio",
          checked: () => lumine.config.get("toolbar.position") === "Right",
          didDispatch: () => this.ensureView().setPosition("Right"),
        },
        "toolbar:position-bottom": {
          description: "Put the toolbar along the bottom of the window.",
          type: "radio",
          checked: () => lumine.config.get("toolbar.position") === "Bottom",
          didDispatch: () => this.ensureView().setPosition("Bottom"),
        },
        "toolbar:position-left": {
          description: "Put the toolbar down the left of the window.",
          type: "radio",
          checked: () => lumine.config.get("toolbar.position") === "Left",
          didDispatch: () => this.ensureView().setPosition("Left"),
        },
      }),
    );

    // Prepare the toolbar without docking an empty panel. A consumer that requests the
    // service or a command dispatched immediately after activation still uses
    // ensureView() as a synchronous fallback.
    queueMicrotask(() => {
      if (this.activationGeneration === generation) this.ensureView();
    });
  },

  ensureView() {
    return (this.view ??= new ToolbarView());
  },

  deactivate() {
    this.activationGeneration++;
    const subscriptions = this.subscriptions;
    const view = this.view;
    const styles = iconsetStyles;
    this.subscriptions = null;
    this.view = null;
    iconsetStyles = new Map();
    try {
      view?.destroy();
    } finally {
      try {
        subscriptions?.dispose();
      } finally {
        removeIconsetStyles(styles);
      }
    }
  },

  provideToolbar() {
    const owner = this.subscriptions;
    const generation = this.activationGeneration;
    return (group) => {
      const current =
        owner &&
        !owner.disposed &&
        this.subscriptions === owner &&
        this.activationGeneration === generation;
      return new ToolbarManager(group, current ? this.ensureView() : null);
    };
  },
};
