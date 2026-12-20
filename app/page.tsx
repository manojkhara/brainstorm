export default function Home() {
  return (
    <>
      <h1 className="text-3xl font-semibold">Examination practice</h1>
      <p className="mt-3 max-w-prose text-muted">
        Attempt previous examination questions, use a hint when you are stuck, then study the worked
        solution.
      </p>
      <section className="mt-10 rounded-lg border border-border p-6" aria-labelledby="courses">
        <h2 id="courses" className="text-lg font-medium">
          Courses
        </h2>
        <p className="mt-2 text-muted">No courses have been published yet.</p>
      </section>
    </>
  );
}
