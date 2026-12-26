const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const { Disposable } = require("lumine");

describe("toolbar service retirement", () => {
  let main, factory, consumer, workspace;

  beforeEach(async () => {
    workspace = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspace);
    consumer = lumine.packages.serviceHub.consume("toolbar", "^1.0.0", (value) => {
      factory = value;
      return new Disposable();
    });
    main = (await lumine.packages.activatePackage("toolbar")).mainModule;
  });

  afterEach(async () => {
    consumer.dispose();
    if (lumine.packages.isPackageActive("toolbar"))
      await lumine.packages.deactivatePackage("toolbar");
    main.deactivate();
  });

  it("keeps a retained service factory inert after provider deactivation and reactivation", async () => {
    const retained = factory;
    await lumine.packages.deactivatePackage("toolbar");
    const item = retained("late").addButton({ text: "Late", callback() {}, tooltip: "Late" });
    assert.equal(workspace.querySelectorAll(".toolbar").length, 0);
    assert.equal(item.element, null);
    main = (await lumine.packages.activatePackage("toolbar")).mainModule;
    const current = main.view;
    retained("late-again").addSpacer();
    assert.equal(workspace.querySelectorAll(".toolbar").length, 0);
    assert.equal(main.view, current);
    assert.equal(current.items.length, 0);
  });

  it("does not allocate tooltips or icon styles through a retained manager", async (t) => {
    const manager = factory("retained");
    await lumine.packages.deactivatePackage("toolbar");
    t.mock.method(lumine.tooltips, "add");
    const button = manager.addButton({
      icon: "gear",
      iconset: "fa",
      callback() {},
      tooltip: "Late",
    });
    assert.equal(lumine.tooltips.add.mock.callCount(), 0);
    assert.equal(document.head.querySelector('link[href*="toolbar/iconsets/"]'), null);
    assert.equal(button.element, null);
    button.setEnabled(true);
    button.setSelected(true);
    assert.equal(button.getSelected(), false);
    button.destroy();
    manager.removeItems();
  });

  it("leaves a borrowed item in its owner DOM when a retired manager is called", async () => {
    const manager = factory("borrowed");
    const item = document.createElement("div");
    workspace.appendChild(item);
    await lumine.packages.deactivatePackage("toolbar");
    const handle = manager.addItem({ element: item });
    assert.equal(item.parentElement, workspace);
    handle.destroy();
    assert.equal(item.parentElement, workspace);
    item.remove();
  });

  it("preserves replacement activation resources created during owned cleanup", async () => {
    factory("older").addButton({ icon: "gear", iconset: "fa", callback() {} });
    let replacement;
    // Exercise opaque cleanup reentry through the real owned CompositeDisposable.
    main.subscriptions.add(
      new Disposable(() => {
        main.activate();
        replacement = main
          .provideToolbar()("replacement")
          .addButton({ icon: "settings", iconset: "mdi", callback() {} });
      }),
    );
    await lumine.packages.deactivatePackage("toolbar");
    assert.equal(main.view.element.contains(replacement.element), true);
    assert.equal(workspace.querySelectorAll(".toolbar").length, 1);
    assert.notEqual(
      document.head.querySelector(
        'link[href="lumine://toolbar/iconsets/mdi/materialdesignicons.css"]',
      ),
      null,
    );
    assert.equal(
      document.head.querySelector(
        'link[href="lumine://toolbar/iconsets/font-awesome/font-awesome.css"]',
      ),
      null,
    );
  });
});
