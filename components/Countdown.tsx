"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/** Shows the wait. The server decides when it ends; this only asks again at zero. */
export function Countdown({ ms }: { ms: number }) {
  const router = useRouter();
  const [seconds, setSeconds] = useState(Math.ceil(ms / 1000));
  useEffect(() => {
    const end = Date.now() + ms;
    const timer = setInterval(() => {
      const left = Math.ceil((end - Date.now()) / 1000);
      setSeconds(Math.max(0, left));
      if (left <= 0) {
        clearInterval(timer);
        router.refresh();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [ms, router]);
  return (
    <div className="mt-3">
      <p>
        Answer and solution unlock in <strong className="tabular-nums">{seconds}</strong> seconds.
      </p>
      <progress className="mt-2 w-full" max={60} value={60 - seconds} aria-label="Waiting time" />
    </div>
  );
}
