import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getMe } from "@/lib/db";

export default async function InstructorLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  if (!me) redirect("/login?next=/instructor");
  if (!me.instructor) notFound();
  return (
    <>
      <nav aria-label="Instructor" className="mb-6 flex flex-wrap gap-x-5 gap-y-1 border-b border-border pb-3 text-sm">
        {[["", "Papers"], ["/questions", "Questions"], ["/reports", "Error reports"], ["/catalog", "Courses and tags"]].map(
          ([path, label]) => (
            <Link key={path} href={`/instructor${path}`} className="link">
              {label}
            </Link>
          ),
        )}
      </nav>
      {children}
    </>
  );
}
