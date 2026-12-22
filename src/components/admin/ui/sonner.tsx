"use client"

import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useEffect, useState } from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  // Panel teması <html class="dark"> ile belirlenir (bkz. components/admin/theme.ts).
  const [theme, setTheme] = useState<"light" | "dark">("light")
  useEffect(() => {
    const read = () => setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light")
    read()
    const mo = new MutationObserver(read)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] })
    return () => mo.disconnect()
  }, [])

  // Dar ekranda (alt sekme çubuğu varken) bildirimler çubuğun üstünde durur; yoksa çubuğu ve
  // bildirimdeki "Geri al" düğmesini örterdi.
  const [compact, setCompact] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 63.99rem)")
    const read = () => setCompact(mq.matches)
    read()
    mq.addEventListener("change", read)
    return () => mq.removeEventListener("change", read)
  }, [])
  // Toplu işlem çubuğu açıkken (BulkBar.tsx) onun da üstüne çıkar.
  const lift = { bottom: `max(${compact ? "5.25rem + env(safe-area-inset-bottom)" : "24px"}, var(--bulk-lift, 0px))` }

  return (
    <Sonner
      theme={theme}
      offset={lift}
      mobileOffset={lift}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
