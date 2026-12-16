import Image from "next/image";
import Link from "next/link";
export function Brand({ light = false }: { light?: boolean }) {
  return (
    <Link
      href="/2026"
      className={`brand ${light ? "light" : ""}`}
      aria-label="Cavic Festival home"
    >
      <Image src="/logo.png" width={42} height={42} alt="" />
      <span>
        Cavic Festival<small>Creativity & Technology</small>
      </span>
    </Link>
  );
}
export function Poster() {
  return (
    <Image
      src="/2027-festival-flyer.jpg"
      alt="Cavic Festival 2027 flyer"
      width={1672}
      height={941}
      priority
      className="festival-poster"
    />
  );
}
