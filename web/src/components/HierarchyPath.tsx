import React from "react";

export function splitHierarchyPath(name: string): { parent: string | null; leaf: string } {
  const sep = " > ";
  const idx = name.lastIndexOf(sep);
  if (idx === -1) {
    return { parent: null, leaf: name };
  }
  return {
    parent: name.slice(0, idx),
    leaf: name.slice(idx + sep.length),
  };
}

export interface HierarchyPathProps {
  name: string;
  dimParents?: boolean;
  parentClassName?: string;
  leafClassName?: string;
}

export const HierarchyPath: React.FC<HierarchyPathProps> = ({
  name,
  dimParents = true,
  parentClassName = "opacity-60",
  leafClassName,
}) => {
  const { parent, leaf } = splitHierarchyPath(name);
  if (parent === null || !dimParents) {
    return leafClassName ? <span className={leafClassName}>{name}</span> : <>{name}</>;
  }
  return (
    <>
      <span className={parentClassName}>{parent} &gt; </span>
      {leafClassName ? <span className={leafClassName}>{leaf}</span> : leaf}
    </>
  );
};
