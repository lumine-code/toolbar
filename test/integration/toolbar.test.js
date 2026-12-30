const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("toolbar", () => {
  let main;
  let workspaceElement;

  beforeEach(async () => {
    lumine.config.set("toolbar.visible", true);
    lumine.config.set("toolbar.position", "Left");
    lumine.config.set("toolbar.iconSize", "24px");
    lumine.config.set("toolbar.fullWidth", true);
    const pack = await lumine.packages.activatePackage("toolbar");
    main = pack.mainModule;
    workspaceElement = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspaceElement);
  });

  afterEach(async () => {
    await lumine.packages.deactivatePackage("toolbar");
  });

  it("docks at the left edge by default", () => {
    main
      .provideToolbar()("spec")
      .addButton({ text: "Action", callback() {} });
    assert.equal(main.view.panel.getItem(), main.view.element);
    assert.equal(main.view.element.classList.contains("toolbar-vertical"), true);
  });

  it("keeps a focused vertical control mounted when horizontal width settings change", (t) => {
    const previous = lumine.config.get("toolbar.fullWidth");
    t.after(() => lumine.config.set("toolbar.fullWidth", previous));
    const control = document.createElement("input");
    main.provideToolbar()("spec").addItem({ element: control });
    const panel = main.view.panel;
    control.focus();
    lumine.config.set("toolbar.fullWidth", !previous);
    assert.equal(main.view.panel, panel);
    assert.equal(document.activeElement, control);
  });

  for (const [position, size, offset] of [
    ["Left", "height", "scrollTop"],
    ["Top", "width", "scrollLeft"],
  ]) {
    it(`tracks both ${position} overflow shadows across a local resize and a scroll`, async (t) => {
      const previous = lumine.config.get("toolbar.useGutter");
      t.after(() => lumine.config.set("toolbar.useGutter", previous));
      lumine.config.set("toolbar.position", position);
      lumine.config.set("toolbar.useGutter", true);
      const control = document.createElement("div");
      control.style.flex = "none";
      control.style[size] = "40px";
      main.provideToolbar()("spec").addItem({ element: control });
      const bar = main.view.element;
      bar.style[size] = "120px";
      bar.style.setProperty("--text-color", "red");
      const has = (side) => bar.classList.contains(`gutter-${side}`);
      await globalThis.waitForFrames(() => !main.view.gutterFrame.pending);
      assert.equal(has("end"), false);
      control.style[size] = "360px";
      await globalThis.waitForFrames(() => has("end"), {
        description: "larger control overflows the toolbar",
      });
      assert.equal(has("start"), false);
      bar[offset] = 60;
      await globalThis.waitForFrames(() => has("start") && has("end"), {
        description: "both edges overflow",
      });
      assert.equal(getComputedStyle(bar).boxShadow.match(/inset/g)?.length, 2);
      bar[offset] = 500;
      await globalThis.waitForFrames(() => !has("end"), {
        description: "end of controls is visible",
      });
      assert.equal(has("start"), true);
      bar.style[size] = "500px";
      await globalThis.waitForFrames(() => !has("start") && !has("end"));
      bar.style[size] = "120px";
      await globalThis.waitForFrames(() => has("end"), {
        description: "a narrower panel clips controls",
      });
      lumine.config.set("toolbar.useGutter", false);
      assert.equal(has("end"), false);
      assert.equal(main.view.gutterFrame.pending, false);
    });
  }

  it("places horizontal shadows on the clipped edges of a right-to-left strip", async (t) => {
    const previous = lumine.config.get("toolbar.useGutter");
    t.after(() => lumine.config.set("toolbar.useGutter", previous));
    lumine.config.set("toolbar.position", "Top");
    lumine.config.set("toolbar.useGutter", true);
    const control = document.createElement("div");
    control.style.cssText = "flex:none;width:360px";
    main.provideToolbar()("spec").addItem({ element: control });
    const bar = main.view.element;
    bar.style.width = "120px";
    bar.style.direction = "rtl";
    await globalThis.waitForFrames(() => bar.classList.contains("gutter-start"));
    assert.ok(!bar.classList.contains("gutter-end"));
    bar.scrollLeft = -500;
    await globalThis.waitForFrames(() => bar.classList.contains("gutter-end"));
    assert.ok(!bar.classList.contains("gutter-start"));
  });

  it("reports menu position choices when settings change outside the menu", () => {
    const state = (command) =>
      lumine.commands.getCommandState(command, { target: workspaceElement });
    assert.equal(state("toolbar:toggle"), null);
    assert.deepEqual(state("toolbar:position-left"), { type: "radio", checked: true });
    lumine.config.set("toolbar.position", "Right");
    assert.equal(state("toolbar:position-left").checked, false);
    assert.equal(state("toolbar:position-right").checked, true);
  });

  it("accepts a native control constructed in an auxiliary document", async () => {
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    try {
      const element = extra.getDocument().createElement("span");
      element.textContent = "Auxiliary control";
      const item = main.provideToolbar()("spec").addItem({ element });
      assert.equal(item.element, element);
      assert.equal(main.view.element.contains(element), true);
      assert.equal(element.ownerDocument, document);
    } finally {
      await lumine.workspace.discardEditorWindows();
    }
  });

  it("reserves no workspace space without controls, including spacer-only groups", () => {
    assert.equal(workspaceElement.querySelector(".toolbar"), null);
    main.provideToolbar()("spec").addSpacer();
    lumine.commands.dispatch(workspaceElement, "toolbar:position-bottom");
    assert.equal(main.view.panel, null);
    assert.equal(workspaceElement.querySelector(".toolbar"), null);
    assert.equal(lumine.config.get("toolbar.visible"), true);
  });

  it("undocks after the last control is removed and returns when a control is added", () => {
    const group = main.provideToolbar()("spec");
    group.addSpacer();
    const button = group.addButton({ text: "Action", callback() {} });
    assert.equal(workspaceElement.querySelector(".toolbar"), main.view.element);
    button.destroy();
    assert.equal(main.view.panel, null);
    assert.equal(workspaceElement.querySelector(".toolbar"), null);
    group.addButton({ text: "Another", callback() {} });
    assert.equal(workspaceElement.querySelector(".toolbar"), main.view.element);
  });

  it("does not reveal new controls when the toolbar is disabled in settings", () => {
    lumine.config.set("toolbar.visible", false);
    main
      .provideToolbar()("spec")
      .addButton({ text: "Action", callback() {} });
    assert.equal(workspaceElement.querySelector(".toolbar"), null);
    lumine.config.set("toolbar.visible", true);
    assert.equal(workspaceElement.querySelector(".toolbar"), main.view.element);
  });

  it("closes the center editor from a toolbar control while retaining the toolbar", async () => {
    const editor = await lumine.workspace.open();
    main.view.show();
    const button = main
      .provideToolbar()("spec")
      .addButton({ text: "Action", callback() {} });

    await lumine.commands.dispatch(button.element, "core:close");

    assert.equal(workspaceElement.querySelector(".toolbar"), main.view.element);
    assert.equal(editor.isDestroyed(), true);
  });

  it("adds grouped controls in priority order", () => {
    const getToolbar = main.provideToolbar();
    const group = getToolbar("spec");
    const later = group.addButton({ text: "Later", callback() {}, priority: 20 });
    const first = group.addButton({ text: "First", callback() {}, priority: 10 });
    const spacer = group.addSpacer({ priority: 15 });

    assert.deepEqual(main.view.items, [first, spacer, later]);
    assert.equal(main.view.element.textContent, "FirstLater");
  });

  it("keeps the Devicon font on the glyph and leaves text labels in the UI font", async () => {
    const group = main.provideToolbar()("spec");
    const label = group.addButton({ text: "Python", callback() {} }).element;
    const button = group.addButton({
      iconset: "devicon",
      icon: "python-plain",
      text: "Python",
      callback() {},
    }).element;
    await globalThis.conditionPromise(
      () => getComputedStyle(button, "::before").content.includes("\ueb89"),
      "load the Python glyph from the Devicon stylesheet",
    );
    assert.match(getComputedStyle(button, "::before").fontFamily, /devicon/i);
    assert.equal(getComputedStyle(button).fontFamily, getComputedStyle(label).fontFamily);
  });

  it("loads bundled icon styles only when their iconset is used", async () => {
    const selector = 'link[href="lumine://toolbar/iconsets/mdi/materialdesignicons.css"]';
    assert.equal(document.head.querySelector(selector), null);

    main
      .provideToolbar()("spec")
      .addButton({ icon: "settings", iconset: "mdi", callback() {} });

    assert.notEqual(document.head.querySelector(selector), null);
    await lumine.packages.deactivatePackage("toolbar");
    assert.equal(document.head.querySelector(selector), null);
  });

  it("names icon-only controls and uses the toolbar style for all controls", () => {
    const group = main.provideToolbar()("spec");
    const icon = group.addButton({ icon: "gear", ariaLabel: "Open settings", callback() {} });
    const labeled = group.addButton({ icon: "gear", text: "Settings", callback() {} });
    const badged = group.addButton({
      icon: "bell",
      text: '<span class="badge">2</span>',
      html: true,
      callback() {},
    });

    assert.equal(icon.element.getAttribute("aria-label"), "Open settings");
    for (const control of [icon, labeled, badged]) {
      assert.ok(control.element.classList.contains("toolbar-button"));
      assert.ok(!control.element.classList.contains("icon-button"));
    }
  });

  it("dispatches command callbacks without stealing editor focus", async (t) => {
    const editor = await lumine.workspace.open();
    const editorElement = lumine.views.getView(editor);
    editorElement.focus();
    const command = t.mock.fn();
    const disposable = lumine.commands.add(editorElement, "spec:toolbar-command", command);
    const button = main.provideToolbar()("spec").addButton({
      icon: "gear",
      callback: "spec:toolbar-command",
    });

    button.element.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    button.element.click();

    assert.ok(command.mock.callCount() > 0);
    assert.equal(editorElement.contains(document.activeElement), true);
    disposable.dispose();
    editor.destroy();
  });

  it("tracks selected and enabled button state", (t) => {
    const button = main
      .provideToolbar()("spec")
      .addButton({ callback() {} });
    const callback = t.mock.fn();
    button.options.callback = callback;

    button.setSelected(true);
    assert.equal(button.getSelected(), true);
    button.setEnabled(false);
    button.element.click();
    assert.equal(callback.mock.callCount(), 0);
  });

  it("removes only controls owned by a group", () => {
    const getToolbar = main.provideToolbar();
    const first = getToolbar("first");
    const second = getToolbar("second");
    first.addButton({ text: "First", callback() {} });
    second.addButton({ text: "Second", callback() {} });

    first.removeItems();

    assert.equal(main.view.items.length, 1);
    assert.equal(main.view.items[0].group, "second");
  });

  it("moves between workspace edges through commands", () => {
    main
      .provideToolbar()("spec")
      .addButton({ text: "Action", callback() {} });
    lumine.commands.dispatch(workspaceElement, "toolbar:position-bottom");
    const footer = lumine.views.getView(lumine.workspace.panelContainers.footer);

    assert.equal(footer.querySelector(".toolbar"), main.view.element);
    assert.equal(main.view.element.classList.contains("toolbar-horizontal"), true);
  });

  it("toggles visibility and removes its panel on deactivation", async () => {
    main
      .provideToolbar()("spec")
      .addButton({ text: "Action", callback() {} });
    lumine.commands.dispatch(workspaceElement, "toolbar:toggle");
    assert.equal(workspaceElement.querySelector(".toolbar"), null);
    lumine.commands.dispatch(workspaceElement, "toolbar:toggle");
    assert.equal(workspaceElement.querySelector(".toolbar"), main.view.element);

    await lumine.packages.deactivatePackage("toolbar");
    assert.equal(workspaceElement.querySelector(".toolbar"), null);
  });
});
