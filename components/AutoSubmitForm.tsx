"use client";
import Form from "next/form";
import { useRef } from "react";

// GET filter form that applies itself: selects submit on change, text inputs on Enter or when they lose focus.
// Without JS it is a plain form; pass a <noscript> button as a child for that case.
export default function AutoSubmitForm({ action, className, children }: { action: string; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLFormElement>(null);
  return (
    <Form
      ref={ref}
      action={action}
      className={className}
      onChange={(e) => { if ((e.target as HTMLElement).tagName === "SELECT") ref.current?.requestSubmit(); }}
      onBlur={(e) => {
        const t = e.target as unknown as HTMLInputElement;
        if (t.tagName === "INPUT" && t.value !== t.defaultValue) ref.current?.requestSubmit();
      }}
    >
      {children}
    </Form>
  );
}
