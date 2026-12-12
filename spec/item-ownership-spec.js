describe("toolbar returned item ownership", () => {
  let main, firstGroup, secondGroup;

  function item(group, name, priority) {
    const element = document.createElement("button");
    element.dataset.item = name;
    return group.addItem({ element, priority });
  }

  beforeEach(async () => {
    jasmine.attachToDOM(lumine.views.getView(lumine.workspace));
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
    expect(main.view.items).toEqual([first, middle, last]);
    expect(
      [...main.view.element.querySelectorAll("[data-item]")].map((element) => element.dataset.item),
    ).toEqual(["first", "middle", "last"]);
  });

  it("removes individually destroyed spacers and preserves the other group on later cleanup", () => {
    const spacer = firstGroup.addSpacer({ priority: 1 });
    const remaining = item(secondGroup, "remaining", 2);
    spacer.destroy();
    expect(main.view.items).toEqual([remaining]);
    spacer.destroy();
    firstGroup.removeItems();
    expect(main.view.items).toEqual([remaining]);
    expect(remaining.element.isConnected).toBe(true);
  });

  it("refreshes gutter layout after individual removal and does nothing on repeated removal", () => {
    const handle = item(firstGroup, "remove", 1);
    spyOn(main.view, "drawGutter").and.callThrough();
    handle.destroy();
    expect(main.view.drawGutter).toHaveBeenCalledTimes(1);
    handle.destroy();
    expect(main.view.drawGutter).toHaveBeenCalledTimes(1);
  });

  it("coalesces visible gutter work and rejects a retired panel's callback after a remount", () => {
    lumine.config.set("toolbar.useGutter", true);
    item(firstGroup, "first", 1);
    const view = main.view;
    view.gutterFrame.cancel();
    const owner = view.element.ownerDocument.defaultView;
    const request = spyOn(owner, "requestAnimationFrame").and.callThrough();
    const cancel = spyOn(owner, "cancelAnimationFrame").and.callThrough();
    const measure = spyOn(view, "updateGutter");
    view.drawGutter();
    view.drawGutter();
    view.element.dispatchEvent(new Event("scroll"));
    expect(request).toHaveBeenCalledTimes(1);
    const previous = request.calls.first();
    view.hide();
    expect(cancel).toHaveBeenCalledWith(previous.returnValue);
    expect(view.gutterFrame.pending).toBeFalse();
    view.show();
    previous.args[0](10);
    expect(measure).not.toHaveBeenCalled();
    expect(view.gutterFrame.pending).toBeTrue();
    view.destroy();
    expect(view.gutterFrame.pending).toBeFalse();
  });

  it("stops scheduling and clears both shadows while gutters are disabled", () => {
    lumine.config.set("toolbar.useGutter", true);
    item(firstGroup, "first", 1);
    const view = main.view;
    view.element.classList.add("gutter-start", "gutter-end");
    expect(view.gutterFrame.pending).toBeTrue();
    lumine.config.set("toolbar.useGutter", false);
    view.element.dispatchEvent(new Event("scroll"));
    item(secondGroup, "second", 2);
    expect(view.gutterFrame.pending).toBeFalse();
    expect(view.element.classList.contains("gutter-start")).toBeFalse();
    expect(view.element.classList.contains("gutter-end")).toBeFalse();
    lumine.config.set("toolbar.useGutter", true);
    expect(view.gutterFrame.pending).toBeTrue();
  });

  it("releases a panel returned after synchronous teardown during registration", () => {
    lumine.config.set("toolbar.useGutter", true);
    const view = main.view;
    const panel = { destroy: jasmine.createSpy("retire panel") };
    spyOn(view, "createPanel").and.callFake(() => {
      view.destroy();
      return panel;
    });
    item(firstGroup, "first", 1);
    expect(panel.destroy).toHaveBeenCalledTimes(1);
    expect(view.panel).toBeNull();
    expect(view.gutterWindow).toBeNull();
    expect(view.gutterFrame.pending).toBeFalse();
  });

  it("releases a button's tooltip and listeners once without removing a shared iconset", () => {
    const addTooltip = lumine.tooltips.add.bind(lumine.tooltips);
    let tooltip;
    spyOn(lumine.tooltips, "add").and.callFake((...args) => {
      tooltip = addTooltip(...args);
      spyOn(tooltip, "dispose").and.callThrough();
      return tooltip;
    });
    const callback = jasmine.createSpy("callback");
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
    expect(callback).not.toHaveBeenCalled();
    expect(tooltip.dispose).toHaveBeenCalledTimes(1);
    expect(stylesheet.isConnected).toBe(true);
    expect(main.view.items).toEqual([remaining]);
    firstGroup.removeItems();
    expect(remaining.element.isConnected).toBe(true);
  });

  it("destroys every remaining item once on provider teardown without skipping a shrinking collection", async () => {
    const handles = [
      item(firstGroup, "one", 1),
      firstGroup.addSpacer({ priority: 2 }),
      secondGroup.addButton({ callback() {}, priority: 3 }),
    ];
    const elements = handles.map((handle) => handle.element);
    for (const handle of handles) spyOn(handle, "destroy").and.callThrough();
    const view = main.view;
    await lumine.packages.deactivatePackage("toolbar");
    expect(view.items).toEqual([]);
    for (let index = 0; index < handles.length; index++) {
      expect(handles[index].destroy).toHaveBeenCalledTimes(1);
      expect(elements[index].isConnected).toBe(false);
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
    expect(main.view.items).toEqual([current]);
    expect(current.element.isConnected).toBe(true);
  });
});
