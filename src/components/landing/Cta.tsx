import { Button } from "@/components/ui/Button";
import { Reveal, RevealLines } from "@/components/ui/Reveal";

export function Cta() {
  return (
    <section id="cta" className="border-t border-line px-[var(--pad)] py-36 text-center">
      <Reveal as="p" className="eyebrow">
        Two minutes for the photos, about ten seconds to build
      </Reveal>
      <RevealLines
        className="mb-10 mt-3.5 font-serif text-[clamp(56px,10vw,150px)] font-normal leading-none"
        lines={["Meet your", <em key="twin" className="text-mute">twin.</em>]}
      />
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button href="/create-avatar" variant="primary" arrow magnetic>
          Create my avatar
        </Button>
        <Button href="/try-on" arrow>
          Try on in 3D
        </Button>
      </div>
    </section>
  );
}
