import { avatarUrl, profilePicture } from "@/lib/moodle/avatar";
import type { SiteInfo } from "@/lib/moodle/types";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

/** Leave alt empty when the name is shown next to the picture (WCAG 1.1.1). */
export function Avatar({ me, size = 32, alt = "" }: { me: SiteInfo; size?: number; alt?: string }) {
	const src = avatarUrl(me.userpictureurl, size);
	return <Picture key={src} me={me} size={size} alt={alt} src={src} />;
}

function Picture({ me, size, alt, src }: { me: SiteInfo; size: number; alt: string; src: string }) {
	const [failed, setFailed] = useState<string[]>([]);
	const fallback = !src || failed.includes(src);
	const { data } = useQuery({
		queryKey: ["profilePicture", me.siteurl, me.userid],
		queryFn: ({ signal }) => profilePicture(me.userid, signal),
		enabled: fallback,
		retry: false,
		staleTime: 10 * 60_000
	});
	const url = fallback ? avatarUrl(data, size) : src;
	const show = url && !failed.includes(url);
	return (
		<span className="avatar shrink-0 items-center justify-center overflow-hidden rounded-full bg-base-300" style={{ width: size, height: size, fontSize: `${(size * 0.36) / 16}rem` }}>
			{show ? (
				<img src={url} alt={alt} referrerPolicy="no-referrer" onError={() => setFailed(prev => [...prev, url])} />
			) : (
				<span {...(alt ? { role: "img", "aria-label": alt } : { "aria-hidden": true })}>{me.firstname.slice(-2)}</span>
			)}
		</span>
	);
}
