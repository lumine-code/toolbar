const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("toolbar returned item ownership", () => {
  let main, firstGroup, secondGroup;

  function item(group, name, priority) {
    const element = document.createElement("button");
    element.dataset.item = name;
    return group.addItem({ element, priority });
  }

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    main = (await lumine.packages.activatePackage("toolbar")).mainModule;
    const getToolbar = main.provideToolbar();
    firstGroup = getToolbar("first");
    secondGroup = getToolbar("second");
  });

  afterEach(async () => {
    if (lumine.packages.isPackageActive("toolbar"))
      await lumine.packages.deactivatePackage("toolbar");
  });

  it("removes the exact destroyed record before inserting another priority", () => {
    const first = item(firstGroup, "first", 1);
    const removed = item(firstGroup, "removed", 2);
    const last = item(secondGroup, "last", 3);
    removed.destroy();
    const middle = item(firstGroup, "middle", 1.5);
    assert.deepEqual(main.view.items, [first, middle, last]);
    assert.deepEqual(
      [...main.view.element.querySelectorAll("[data-item]")].map((element) => element.dataset.item),
      ["first", "middle", "last"],
    );
  });

  it("removes individually destroyed spacers and preserves the other group on later cleanup", () => {
    const spacer = firstGroup.addSpacer({ priority: 1 });
    const remaining = item(secondGroup, "remaining", 2);
    spacer.destroy();
    assert.deepEqual(main.view.items, [remaining]);
    spacer.destroy();
    firstGroup.removeItems();
    assert.deepEqual(main.view.items, [remaining]);
    assert.equal(remaining.element.isConnected, true);
  });

  it("refreshes gutter layout after individual removal and does nothing on repeated removal", (t) => {
    const handle = item(firstGroup, "remove", 1);
    t.mock.method(main.view, "drawGutter");
    handle.destroy();
    assert.equal(main.view.drawGutter.mock.callCount(), 1);
    handle.destroy();
    assert.equal(main.view.drawGutter.mock.callCount(), 1);
  });

  it("coalesces visible gutter work and rejects a retired panel's callback after a remount", (t) => {
    lumine.config.set("toolbar.useGutter", true);
    item(firstGroup, "first", 1);
    const view = main.view;
    view.gutterFrame.cancel();
    const owner = view.element.ownerDocument.defaultView;
    const request = t.mock.method(owner, "requestAnimationFrame");
    const cancel = t.mock.method(owner, "cancelAnimationFrame");
    const measure = t.mock.method(view, "updateGutter", () => {});
    view.drawGutter();
    view.drawGutter();
    view.element.dispatchEvent(new Event("scroll"));
    assert.equal(request.mock.callCount(), 1);
    const previous = request.mock.calls[0];
    view.hide();
    assert.equal(
      cancel.mock.calls.some(
        ({ arguments: args }) => args.length === 1 && args[0] === previous.result,
      ),
      true,
    );
    assert.equal(view.gutterFrame.pending, false);
    view.show();
    previous.arguments[0](10);
    assert.equal(measure.mock.callCount(), 0);
    assert.equal(view.gutterFrame.pending, true);
    view.destroy();
    assert.equal(view.gutterFrame.pending, false);
  });

  it("stops scheduling and clears both shadows while gutters are disabled", () => {
    lumine.config.set("toolbar.useGutter", true);
    item(firstGroup, "first", 1);
    const view = main.view;
    view.element.classList.add("gutter-start", "gutter-end");
    assert.equal(view.gutterFrame.pending, true);
    lumine.config.set("toolbar.useGutter", false);
    view.element.dispatchEvent(new Event("scroll"));
    item(secondGroup, "second", 2);
    assert.equal(view.gutterFrame.pending, false);
    assert.equal(view.element.classList.contains("gutter-start"), false);
    assert.equal(view.element.classList.contains("gutter-end"), false);
    lumine.config.set("toolbar.useGutter", true);
    assert.equal(view.gutterFrame.pending, true);
  });

  it("releases a panel returned after synchronous teardown during registration", (t) => {
    lumine.config.set("toolbar.useGutter", true);
    const view = main.view;
    const panel = { destroy: t.mock.fn() };
    t.mock.method(view, "createPanel", () => {
      view.destroy();
      return panel;
    });
    item(firstGroup, "first", 1);
    assert.equal(panel.destroy.mock.callCount(), 1);
    assert.equal(view.panel, null);
    assert.equal(view.gutterWindow, null);
    assert.equal(view.gutterFrame.pending, false);
  });

  it("releases a button's tooltip and listeners once without removing a shared iconset", (t) => {
    const addTooltip = lumine.tooltips.add.bind(lumine.tooltips);
    let tooltip;
    t.mock.method(lumine.tooltips, "add", (...args) => {
      tooltip = addTooltip(...args);
      t.mock.method(tooltip, "dispose");
      return tooltip;
    });
    const callback = t.mock.fn();
    const removed = firstGroup.addButton({
      icon: "settings",
      iconset: "mdi",
      tooltip: "Remove",
      callback,
    });
    const element = removed.element;
    const remaining = secondGroup.addButton({ icon: "settings", iconset: "mdi", callback() {} });
    const stylesheet = document.head.querySelector(
      'link[href="lumine://toolbar/iconsets/mdi/materialdesignicons.css"]',
    );
    removed.destroy();
    removed.destroy();
    element.click();
    assert.equal(callback.mock.callCount(), 0);
    assert.equal(tooltip.dispose.mock.callCount(), 1);
    assert.equal(stylesheet.isConnected, true);
    assert.deepEqual(main.view.items, [remaining]);
    firstGroup.removeItems();
    assert.equal(remaining.element.isConnected, true);
  });

  it("destroys every remaining item once on provider teardown without skipping a shrinking collection", async (t) => {
    const handles = [
      item(firstGroup, "one", 1),
      firstGroup.addSpacer({ priority: 2 }),
      secondGroup.addButton({ callback() {}, priority: 3 }),
    ];
    const elements = handles.map((handle) => handle.element);
    for (const handle of handles) t.mock.method(handle, "destroy");
    const view = main.view;
    await lumine.packages.deactivatePackage("toolbar");
    assert.deepEqual(view.items, []);
    for (let index = 0; index < handles.length; index++) {
      assert.equal(handles[index].destroy.mock.callCount(), 1);
      assert.equal(elements[index].isConnected, false);
    }
  });

  it("does not let a retired handle remove controls belonging to the next package generation", async () => {
    const old = item(firstGroup, "old", 1);
    await lumine.packages.deactivatePackage("toolbar");
    main = (await lumine.packages.activatePackage("toolbar")).mainModule;
    const group = main.provideToolbar()("first");
    const current = item(group, "current", 1);
    old.destroy();
    firstGroup.removeItems();
    assert.deepEqual(main.view.items, [current]);
    assert.equal(current.element.isConnected, true);
  });
});
