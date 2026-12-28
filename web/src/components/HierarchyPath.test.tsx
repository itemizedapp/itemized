import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HierarchyPath, splitHierarchyPath } from "./HierarchyPath";

describe("splitHierarchyPath", () => {
  it("returns null parent for single-level names", () => {
    expect(splitHierarchyPath("Pantry")).toEqual({ parent: null, leaf: "Pantry" });
  });

  it("splits two-level paths on the separator", () => {
    expect(splitHierarchyPath("Kitchen > Fridge")).toEqual({
      parent: "Kitchen",
      leaf: "Fridge",
    });
  });

  it("splits multi-level paths on the last separator", () => {
    expect(splitHierarchyPath("Kitchen > Fridge > Top Shelf")).toEqual({
      parent: "Kitchen > Fridge",
      leaf: "Top Shelf",
    });
  });
});

describe("HierarchyPath", () => {
  it("renders single-level names without a dimmed prefix span", () => {
    const { container } = render(
      <div className="text-slate-600">
        <HierarchyPath name="Pantry" />
      </div>
    );
    const wrapper = container.firstElementChild!;
    expect(wrapper).toHaveTextContent("Pantry");
    expect(wrapper.querySelector("span")).toBeNull();
  });

  it("dims parent prefix relatively while preserving full textContent and inheriting leaf color", () => {
    const { container } = render(
      <div className="text-indigo-800">
        <HierarchyPath name="Kitchen > Fridge > Top Shelf" />
      </div>
    );
    const wrapper = container.firstElementChild!;
    expect(wrapper).toHaveTextContent("Kitchen > Fridge > Top Shelf");
    const dimmed = wrapper.querySelector("span");
    expect(dimmed).not.toBeNull();
    expect(dimmed).toHaveClass("opacity-60");
    expect(dimmed!.className).not.toMatch(/text-slate-/);
    expect(dimmed!.textContent).toBe("Kitchen > Fridge > ");
    expect(wrapper.querySelectorAll("span")).toHaveLength(1);
  });

  it("skips parent dimming when dimParents is false", () => {
    const { container } = render(
      <div>
        <HierarchyPath name="Kitchen > Fridge" dimParents={false} />
      </div>
    );
    const wrapper = container.firstElementChild!;
    expect(wrapper).toHaveTextContent("Kitchen > Fridge");
    expect(wrapper.querySelector("span")).toBeNull();
  });

  it("supports custom parentClassName and leafClassName", () => {
    const { container } = render(
      <div>
        <HierarchyPath
          name="Kitchen > Fridge"
          parentClassName="opacity-50"
          leafClassName="font-semibold"
        />
      </div>
    );
    const spans = container.querySelectorAll("span");
    expect(spans).toHaveLength(2);
    expect(spans[0]).toHaveClass("opacity-50");
    expect(spans[0].textContent).toBe("Kitchen > ");
    expect(spans[1]).toHaveClass("font-semibold");
    expect(spans[1].textContent).toBe("Fridge");
  });
});
