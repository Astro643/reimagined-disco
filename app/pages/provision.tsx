import type { Handle } from "remix/component"

import type { PageMeta } from "../lib/page.ts"
import { Provision } from "../ui/provision.tsx"

export const meta: PageMeta = {
  title: "Setting up · Controller",
  robots: "noindex",
  styles: ["/site.css"],
}

export interface ProvisionPageProps {
  cacheScope?: string
  email: string
  /** True when the account provisioned before — a new device recovers instead of setting up. */
  returning: boolean
}

export function ProvisionPage(handle: Handle<ProvisionPageProps>) {
  return () => <Provision email={handle.props.email} returning={handle.props.returning} cacheScope={handle.props.cacheScope} />
}
