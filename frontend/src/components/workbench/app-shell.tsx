import { useState, type ReactNode } from "react";
import { Link, NavLink } from "react-router-dom";

interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface SidebarItem {
  href: string;
  label: string;
}

interface TenantSummary {
  tenantName: string;
  tenantSlug: string;
}

interface AppShellProps {
  eyebrow: string;
  title: string;
  description: string;
  breadcrumb: BreadcrumbItem[];
  sidebarItems: SidebarItem[];
  tenant?: TenantSummary;
  actionZone?: ReactNode;
  densityPreference?: {comfortable:boolean;onChange:(value:boolean)=>void;message:string};
  children: ReactNode;
}

export function AppShell({
  eyebrow,
  title,
  description,
  breadcrumb,
  sidebarItems,
  tenant,
  actionZone, densityPreference,
  children
}: AppShellProps) {
  const [expanded, setExpanded] = useState(false);
  const [localComfortable, setComfortable] = useState(false);
  const comfortable = densityPreference?.comfortable ?? localComfortable;

  return (
    <div className="workspace overflow-x-clip" data-expanded={expanded} data-density={comfortable ? "comfort" : "compact"}>
      <aside className="workspace-rail">
        <button type="button" className="rail-brand" aria-label={expanded ? "Replier le menu" : "Déplier le menu"}
          aria-expanded={expanded} aria-controls="workspace-links" onClick={() => setExpanded(!expanded)}>
          <b aria-hidden="true">R</b>{expanded && <strong>Ritomer</strong>}
        </button>
        <nav id="workspace-links" aria-label="Navigation principale">
          {sidebarItems.map((item, index) => (
            <NavLink end key={item.href} to={item.href} aria-label={item.label} title={item.label}>
              <span className="rail-symbol" aria-hidden="true">{index === 0 ? "▤" : "▦"}</span>
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="rail-session">{actionZone}</div>
        <details className="rail-options">
          <summary aria-label="Préférences d’affichage" title="Préférences d’affichage">Affichage</summary>
          <div>
            <label><input type="checkbox" checked={comfortable} onChange={e => {
              setComfortable(e.target.checked);densityPreference?.onChange(e.target.checked);
            }} /> Densité Confort</label>
            {densityPreference?.message && <p role="status">{densityPreference.message}</p>}
          </div>
        </details>
      </aside>
      <div className="workspace-body">
        <header className="workspace-header">
          <div>
            <nav aria-label="Breadcrumb"><ol>{breadcrumb.map(item =>
              <li key={item.label}>{item.href ? <Link to={item.href}>{item.label}</Link> : item.label}</li>
            )}</ol></nav>
            <h1>{title}</h1>
            <p>{description}</p>
          </div>
          {tenant && <div aria-label="tenant actif" className="workspace-tenant">
            <small>Espace fiduciaire</small><strong>{tenant.tenantName}</strong><span>{tenant.tenantSlug}</span>
          </div>}
        </header>
        <main className="min-w-0" aria-label={eyebrow}>{children}</main>
      </div>
    </div>
  );
}
