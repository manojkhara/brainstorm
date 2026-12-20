export function Stars({ count }: { count: number }) {
  return (
    <span className="whitespace-nowrap text-star" role="img" aria-label={`${count} of 3 stars`}>
      {"★".repeat(count)}
      <span className="opacity-40">{"☆".repeat(3 - count)}</span>
    </span>
  );
}
