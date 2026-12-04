"use client"

import { Component, type ReactNode } from "react"
import { siteConfig } from "@/config/site"

interface State {
    hasError: boolean;
}

export class ChatbotErrorBoundary extends Component<{ children: ReactNode }, State> {
    state: State = { hasError: false };

    static getDerivedStateFromError(): State {
        return { hasError: true };
    }

    render() {
        if (this.state.hasError) {
            return (
                <p role="alert" className="p-4">
                    Chat sedang bermasalah. <a className="underline" href={`https://wa.me/${siteConfig.whatsappNumber}`}>
                        Hubungi kami lewat Whatsapp
                    </a>
                </p>
            );
        }
        return this.props.children;
    }
}
