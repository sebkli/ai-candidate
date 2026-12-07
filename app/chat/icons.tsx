import Image from "next/image";

const paths = {
  plus: "M12 5v14M5 12h14",
  external: "M7 17 17 7M7 7h10v10",
  docs: "M5 3.5h11l3 3V20H5zM8.5 9h6M8.5 13h7",
  code: "m8 7-5 5 5 5m8-10 5 5-5 5m-3-13-2 16",
  layers: "m3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5",
  branch:
    "M6 4a2 2 0 1 0 .01 0M6 16a2 2 0 1 0 .01 0M18 5a2 2 0 1 0 .01 0M6 8v8m0-2c7 0 12-1 12-5",
  send: "M12 19V5m-6 6 6-6 6 6",
  key: "M14 4a5 5 0 1 1-3.1 8.9L6 18v2H3v-4l6.3-6.3A5 5 0 0 1 14 4Zm2.2 3.4h.01",
  lock: "M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5zM12 14v3",
  close: "m6 6 12 12M18 6 6 18",
  retry: "M4 10a8 8 0 1 1 0 5m0-11v6h6",
  tag: "M3 4h8l10 10-7 7L3 10zM7 7h.01",
  check: "m4 12 5 5L20 6",
};

export function Icon({
  name,
  size = 18,
}: {
  name: keyof typeof paths;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function Avatar({ size }: { size: number }) {
  return (
    <Image
      src="/candidate.png"
      alt=""
      width={size}
      height={size}
      loading="eager"
      unoptimized
      className="pixel-avatar shrink-0"
    />
  );
}
