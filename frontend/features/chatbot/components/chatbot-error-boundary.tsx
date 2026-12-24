"use client";

import { Component, type ReactNode } from "react";
import { siteConfig } from "@/config/site";

interface State {
  hasError: boolean;
}

export class ChatbotErrorBoundary extends Component<
  { children: ReactNode; whatsappNumber?: string },
  State
> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      const wa = this.props.whatsappNumber || siteConfig.whatsappNumber;
      return (
        <p role="alert" className="p-4">
          Chat sedang bermasalah.{" "}
          <a
            className="underline underline-offset-4"
            href={`https://wa.me/${wa}`}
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
