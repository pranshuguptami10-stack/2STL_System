import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Image2Print Studio',
  description: 'Prepare an image and shape a printable 3D model.',
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
