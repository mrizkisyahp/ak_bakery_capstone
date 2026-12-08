"use client";

import { Component, type ReactNode } from "react";
import { siteConfig } from "@/config/site";

interface State {
  hasError: boolean;
}

export class ChatbotErrorBoundary extends Component<
  { children: ReactNode },
  State
> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <p role="alert" className="p-4">
          Chat sedang bermasalah.{" "}
          <a
            className="underline underline-offset-4"
            href={`https://wa.me/${siteConfig.whatsappNumber}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Hubungi kami lewat WhatsApp
            <span className="sr-only"> (buka di tab baru)</span>
          </a>
        </p>
      );
    }
    return this.props.children;
  }
}
