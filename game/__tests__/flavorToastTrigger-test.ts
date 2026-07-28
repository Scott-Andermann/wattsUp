import { nextFlavorToast } from "@/game/flavorToastTrigger";

describe("nextFlavorToast", () => {
  it("toasts the current flavor when flavors first arrive", () => {
    const result = nextFlavorToast(
      {
        landmarkIndex: 1,
        flavor: undefined,
        flavorsVersion: 0,
        lastToastedIndex: null,
        lastToastedVersion: 0,
      },
      { landmarkIndex: 1, flavor: "Dust kicks up on the ridge", flavorsVersion: 1 }
    );
    expect(result.toast).toBe("Dust kicks up on the ridge");
    expect(result.lastToastedIndex).toBe(1);
    expect(result.lastToastedVersion).toBe(1);
  });

  it("toasts when entering a later landmark that already has flavor", () => {
    const result = nextFlavorToast(
      {
        landmarkIndex: 1,
        flavor: "first",
        flavorsVersion: 1,
        lastToastedIndex: 1,
        lastToastedVersion: 1,
      },
      { landmarkIndex: 2, flavor: "The long drag begins", flavorsVersion: 1 }
    );
    expect(result.toast).toBe("The long drag begins");
    expect(result.lastToastedIndex).toBe(2);
  });

  it("does not toast on landmark change when flavor is missing", () => {
    const result = nextFlavorToast(
      {
        landmarkIndex: 0,
        flavor: undefined,
        flavorsVersion: 0,
        lastToastedIndex: null,
        lastToastedVersion: 0,
      },
      { landmarkIndex: 1, flavor: undefined, flavorsVersion: 0 }
    );
    expect(result.toast).toBeNull();
  });

  it("does not re-toast the same landmark without a new flavor batch", () => {
    const result = nextFlavorToast(
      {
        landmarkIndex: 1,
        flavor: "same",
        flavorsVersion: 1,
        lastToastedIndex: 1,
        lastToastedVersion: 1,
      },
      { landmarkIndex: 1, flavor: "same", flavorsVersion: 1 }
    );
    expect(result.toast).toBeNull();
  });

  it("re-toasts the current landmark when a new flavor batch arrives", () => {
    const result = nextFlavorToast(
      {
        landmarkIndex: 0,
        flavor: "old",
        flavorsVersion: 1,
        lastToastedIndex: 0,
        lastToastedVersion: 1,
      },
      { landmarkIndex: 0, flavor: "fresh line", flavorsVersion: 2 }
    );
    expect(result.toast).toBe("fresh line");
    expect(result.lastToastedVersion).toBe(2);
  });
});
