import type { ReactNode } from "react";
import { AuthForm } from "./AuthForm";
import { Icon } from "./Icon";
import { PageHeader } from "./ui";

/**
 * Stands in for a page that needs an account. The guest signs in (or creates
 * an account) right here, and the page they asked for appears in its place.
 */
export function SignInGate({
  back,
  title,
  text,
}: {
  back?: { href: string; label: string };
  title: string;
  text: ReactNode;
}) {
  return (
    <>
      {back && (
        <a className="back-link" href={back.href}>
          <Icon name="arrowLeft" size={18} /> {back.label}
        </a>
      )}
      <PageHeader title={title} description={text} />
      <section className="card gate">
        <AuthForm />
        <p className="gate-foot">
          New to Volatile VPN? <a href="#/app/checkout">Choose a plan</a>, and you'll create your account as part of it.
        </p>
      </section>
    </>
  );
}
