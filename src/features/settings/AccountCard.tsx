import { useSession } from "@/features/auth/session";
import { siteInfoQuery } from "@/features/courses/api";
import { tc } from "@/i18n/common";
import { canUpdatePicture, updatePicture } from "@/lib/moodle/avatar";
import { moodleLink } from "@/lib/moodle/files";
import type { SiteInfo } from "@/lib/moodle/types";
import { Avatar } from "@/shared/ui/Avatar";
import { CameraIcon, SignOutIcon } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { t } from "./messages";

// Preview and upload the same square JPEG. Strip metadata and the original filename.
async function preparePhoto(file: File) {
	if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 10 * 1024 * 1024) throw new Error();
	const image = await createImageBitmap(file);
	try {
		const side = Math.min(image.width, image.height);
		const canvas = document.createElement("canvas");
		canvas.width = canvas.height = Math.min(side, 512);
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error();
		ctx.fillStyle = "white";
		ctx.fillRect(0, 0, canvas.width, canvas.height);
		ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, canvas.width, canvas.height);
		const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.9));
		if (!blob) throw new Error();
		return new File([blob], "profile.jpg", { type: blob.type });
	} finally {
		image.close();
	}
}

function EditProfileLink() {
	return (
		<a className="link text-sm" href={moodleLink("user/edit.php")} target="_blank" rel="noreferrer">
			{t("editOnMoodle")}
			<span className="sr-only">{tc("openInNewTab")}</span>
		</a>
	);
}

export function AccountCard({ me, logout }: { me?: SiteInfo; logout: () => void }) {
	const baseUrl = useSession(s => s.baseUrl);
	const input = useRef<HTMLInputElement>(null);
	const [photo, setPhoto] = useState<File | null>(null);
	const [reading, setReading] = useState(false);
	const [invalid, setInvalid] = useState(false);
	const [saved, setSaved] = useState(false);
	const editable = me && canUpdatePicture(me);

	async function select(file: File) {
		setInvalid(false);
		setSaved(false);
		setReading(true);
		try {
			setPhoto(await preparePhoto(file));
		} catch {
			setInvalid(true);
		} finally {
			setReading(false);
		}
	}

	return (
		<div className="card-quiet p-4">
			<div className="flex items-center gap-3 sm:gap-4">
				{me &&
					(editable ? (
						<button
							type="button"
							className="flex shrink-0 flex-col items-center gap-1 rounded-lg text-xs font-medium text-primary hover:underline"
							onClick={() => input.current?.click()}
							disabled={reading}
							aria-describedby={invalid ? "avatar-error" : "avatar-hint"}
						>
							<span className="relative flex">
								<Avatar me={me} size={48} />
								<span className="absolute -right-1 -bottom-0.5 rounded-full bg-primary p-1 text-primary-content ring-2 ring-base-100">
									<CameraIcon size={13} weight="bold" />
								</span>
							</span>
							{t("changeAvatar")}
						</button>
					) : (
						<Avatar me={me} size={48} />
					))}
				<input
					ref={input}
					type="file"
					accept="image/jpeg,image/png,image/webp"
					hidden
					aria-label={t("changeAvatar")}
					aria-invalid={invalid}
					aria-describedby={invalid ? "avatar-error" : "avatar-hint"}
					onChange={e => {
						const file = e.target.files?.[0];
						e.target.value = "";
						if (file) void select(file);
					}}
				/>
				<div className="min-w-0 grow wrap-anywhere">
					<p className="font-semibold">{me?.firstname}</p>
					<p className="text-sm text-base-content/65">
						{me?.lastname} · {me?.username}
					</p>
					<p className="truncate text-xs text-base-content/65">{baseUrl}</p>
				</div>
				<button className="btn btn-sm shrink-0" onClick={logout}>
					<SignOutIcon size={16} />
					{t("signOut")}
				</button>
			</div>
			<p className="mt-3 text-xs text-base-content/65" id="avatar-hint">
				{editable ? t("avatarHint") : me && <EditProfileLink />}
			</p>
			<p role="status" className="mt-2 text-sm empty:hidden">
				{saved && t("avatarChanged")}
			</p>
			<p id="avatar-error" role="alert" className="mt-2 text-sm text-error empty:hidden">
				{invalid && t("avatarError")}
			</p>
			{photo && me && editable && (
				<PhotoDialog
					me={me}
					photo={photo}
					onClose={updated => {
						setPhoto(null);
						setSaved(updated);
					}}
				/>
			)}
		</div>
	);
}

function PhotoDialog({ me, photo, onClose }: { me: SiteInfo; photo: File; onClose: (updated: boolean) => void }) {
	const queryClient = useQueryClient();
	const dialog = useRef<HTMLDialogElement>(null);
	const preview = useRef<HTMLImageElement>(null);
	const [saving, setSaving] = useState(false);
	const [failed, setFailed] = useState(false);

	useEffect(() => {
		const url = URL.createObjectURL(photo);
		preview.current!.src = url;
		dialog.current!.showModal();
		return () => URL.revokeObjectURL(url);
	}, [photo]);

	async function save() {
		if (saving) return;
		setSaving(true);
		setFailed(false);
		try {
			const url = await updatePicture(photo);
			const queryKey = siteInfoQuery.queryKey;
			const profile = { queryKey: ["profilePicture", me.siteurl, me.userid] };
			await Promise.all([queryClient.cancelQueries({ queryKey }), queryClient.cancelQueries(profile)]);
			void queryClient.invalidateQueries(profile);
			if (url) queryClient.setQueryData(queryKey, old => old && { ...old, userpictureurl: url });
			else void queryClient.invalidateQueries({ queryKey });
			dialog.current?.close("saved");
		} catch {
			setSaving(false);
			setFailed(true);
		}
	}

	return (
		<dialog
			ref={dialog}
			className="modal modal-bottom sm:modal-middle"
			aria-labelledby="photo-title"
			aria-describedby="photo-description"
			onCancel={e => {
				if (saving) e.preventDefault();
			}}
			onClose={e => onClose(e.currentTarget.returnValue === "saved")}
		>
			<div className="modal-box max-w-sm">
				<h3 id="photo-title" className="text-lg font-semibold">
					{t("avatarTitle")}
				</h3>
				<img ref={preview} alt={t("avatarPreview")} className="mx-auto my-5 size-32 rounded-full" />
				<p id="photo-description" className="text-sm text-base-content/75">
					{t("avatarConfirm", me.firstname, me.siteurl)}
				</p>
				<p role="alert" className="mt-3 text-sm text-error empty:hidden">
					{failed && (
						<>
							{t("avatarFailed")} <EditProfileLink />
						</>
					)}
				</p>
				<div className="modal-action">
					<button type="button" className="btn btn-ghost" disabled={saving} onClick={() => dialog.current?.close()}>
						{tc("cancel")}
					</button>
					<button type="button" className="btn btn-primary" disabled={saving} onClick={save}>
						{saving ? tc("loading") : t("avatarSave")}
					</button>
				</div>
			</div>
		</dialog>
	);
}
