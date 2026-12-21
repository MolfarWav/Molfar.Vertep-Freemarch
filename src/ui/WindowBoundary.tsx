import { Component, useEffect, useRef, type ErrorInfo, type ReactNode } from "react";
import { useT } from "@/lib/i18n";

function WindowFailure({ onClose }: { onClose?: () => void }) {
  const t = useT();
  const action = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    action.current?.focus();
  }, []);

  return (
    <div className="km-modal" role="alertdialog" aria-modal="true" aria-label={t("window.error")}>
      <div className="km-dialog">
        <p>{t("window.error")}</p>
        <button type="button" className="btn cta" ref={action} onClick={onClose ?? (() => window.location.reload())}>
          {t(onClose ? "town.close" : "window.reload")}
        </button>
      </div>
    </div>
  );
}

export class WindowBoundary extends Component<{ children: ReactNode; onClose?: () => void }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Freemarch window failed", error, info.componentStack);
  }

  render() {
    return this.state.failed ? <WindowFailure onClose={this.props.onClose} /> : this.props.children;
  }
}
