import React from "react";
import { tx } from "@/i18n/runtime";

interface Props {
  onOpenWizard: () => void;
}
export function NewFieldButton({ onOpenWizard }: Props) {
  return (
    <button type="button" className="btn btn-primary" onClick={onOpenWizard}>
      {tx("New field")}
    </button>
  );
}
