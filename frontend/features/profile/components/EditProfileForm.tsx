"use client";
import {UploadError} from "@/services/fileUpload";

import {useEffect, useState, type FormEvent} from "react";
import {useRouter} from "next/navigation";
import {motion} from "framer-motion";

import {fadeIn} from "@/components/motion";
import {Button} from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {Input} from "@/components/ui/input";
import {PhoneInput, toCanonicalPHPhone} from "@/components/ui/phone-input";
import {Label} from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {AddressFields} from "@/features/address/components/AddressFields";
import {
  isAddressIncomplete,
  toUserAddress,
} from "@/features/address/utils/formatAddress";
import type {AddressFormValue} from "@/features/address/types";
import {useAuth} from "@/features/auth/hooks/useAuth";
import {updateProfileService} from "../services/profileService";
import {validateName, validatePhone, sanitizeNameInput} from "@/features/auth/utils/validators";
import {imageUploadService} from "@/services/imageUploadService";
import {ProfilePictureEditor} from "./ProfilePictureEditor";

type GenderValue = "male" | "female" | "other";

interface EditProfileFormProps {
  redirectTo: string;
  withHeading?: boolean;
  centeredCard?: boolean;
}

export function EditProfileForm({
  redirectTo,
  withHeading = true,
  centeredCard = false,
}: EditProfileFormProps) {
  const {user, setUser} = useAuth();
  const router = useRouter();

  const [firstName, setFirstName] = useState(user?.firstName ?? "");
  const [lastName, setLastName] = useState(user?.lastName ?? "");
  const [gender, setGender] = useState<GenderValue | null>(() => {
    const g = user?.gender?.trim() as GenderValue | string | undefined;
    return g === "male" || g === "female" || g === "other" ? g : null;
  });
  const [phone, setPhone] = useState(() =>
    toCanonicalPHPhone(user?.phoneNumber ?? ""),
  );
  const [value, setValue] = useState<AddressFormValue>(() =>
    user?.address ? {...user.address} : {},
  );
  const [pictureFile, setPictureFile] = useState<File | null>(null);
  const [removePicture, setRemovePicture] = useState(false);
  const [picturePreview, setPicturePreview] = useState<string | null>(null);

  const [error, setError] = useState("");
  const [isSaving, setSaving] = useState(false);

  useEffect(() => {
    return () => {
      if (picturePreview) {
        URL.revokeObjectURL(picturePreview);
      }
    };
  }, [picturePreview]);

  const handlePictureChange = ({
    file,
    removed,
  }: {
    file: File | null;
    removed: boolean;
  }) => {
    setError("");
    setPictureFile(file);
    setRemovePicture(removed);
    setPicturePreview(file ? URL.createObjectURL(file) : null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");

    if (!validateName(firstName)) {
      setError("First name can not contain a number or symbol.");
      return;
    }

    if (!validateName(lastName)) {
      setError("Last name can not contain a number or symbol.");
      return;
    }

    if (!gender) {
      setError("Please choose a gender.");
      return;
    }

    if (!validatePhone(phone)) {
      setError("Enter a valid PH mobile number (e.g. +63 917 123 4567).");
      return;
    }

    if (isAddressIncomplete(value)) {
      setError(
        "Please choose a region, city/municipality, and barangay, or clear the address.",
      );
      return;
    }

    setSaving(true);

    try {
      let profilePicture: string | null | undefined;

      if (pictureFile) {
        const {data} = await imageUploadService(pictureFile);
        profilePicture = data.url;
      } else if (removePicture) {
        profilePicture = null;
      }

      const updated = await updateProfileService({
        firstName,
        lastName,
        gender,
        phoneNumber: phone,
        address: toUserAddress(value),
        ...(profilePicture !== undefined ? {profilePicture} : {}),
      });
      setUser(updated);
      router.push(redirectTo);
    } catch (error) {
      setError(error instanceof UploadError ? error.message : "Failed to update your profile. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddressChange = (next: AddressFormValue) => {
    setError("");
    setValue(next);
  };

  const PageSurface = centeredCard ? Card : "div";
  const Surface = centeredCard ? motion.section : Card;
  const sectionMotion = centeredCard
    ? {variants: fadeIn, initial: "hidden", animate: "visible"}
    : {};
  const SectionHeader = centeredCard ? "header" : CardHeader;
  const SectionContent = centeredCard ? "div" : CardContent;
  const SectionTitle = centeredCard ? "h2" : CardTitle;
  const SectionDescription = centeredCard ? "p" : CardDescription;
  const sectionTitleClass = centeredCard ? "text-xl font-semibold text-primary md:text-2xl" : undefined;
  const descriptionClass = centeredCard ? "mt-1 text-base leading-relaxed text-muted-foreground" : undefined;

  return (
    <PageSurface
      className={centeredCard
        ? "mx-auto w-full min-w-0 max-w-2xl gap-8 rounded-lg border border-border/50 bg-background p-5 ring-0 sm:p-8"
        : "min-w-0 space-y-6"}
    >
      {withHeading ? (
        <div className={centeredCard ? undefined : "pb-2"}>
          <h1 className="text-2xl font-bold tracking-tight text-primary">
            Edit profile
          </h1>
          <p className="mt-1.5 text-base text-muted-foreground leading-relaxed">
            Update your contact details and home address. It is used for your
            orders and rentals.
          </p>
        </div>
      ) : null}

      <Surface {...sectionMotion} className={centeredCard ? "min-w-0 space-y-4" : undefined}>
        <SectionHeader>
          <SectionTitle className={sectionTitleClass}>Personal details</SectionTitle>
          <SectionDescription className={descriptionClass}>
            Your name, gender, and phone number appear on your orders.
          </SectionDescription>
        </SectionHeader>
        <SectionContent>
          <form onSubmit={handleSubmit} className={centeredCard ? "space-y-8 md:space-y-12" : "space-y-6"}>
            <ProfilePictureEditor
              file={pictureFile}
              src={
                picturePreview ??
                (removePicture ? null : user?.profilePicture ?? null)
              }
              firstName={firstName}
              lastName={lastName}
              disabled={isSaving}
              canRemove={Boolean(
                picturePreview ||
                  (!removePicture && user?.profilePicture),
              )}
              onChange={handlePictureChange}
            />

            <div className={centeredCard ? "grid grid-cols-1 gap-4 sm:grid-cols-2" : "grid grid-cols-1 gap-4 border-t border-border/60 pt-5 sm:grid-cols-2"}>
              <div className="space-y-1.5">
                <Label htmlFor="firstName">First name</Label>
                <Input
                  id="firstName"
                  name="firstName"
                  value={firstName}
                  onChange={(e) => {
                    setError("");
                    setFirstName(sanitizeNameInput(e.target.value));
                  }}
                  className="h-10"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lastName">Last name</Label>
                <Input
                  id="lastName"
                  name="lastName"
                  value={lastName}
                  onChange={(e) => {
                    setError("");
                    setLastName(sanitizeNameInput(e.target.value));
                  }}
                  className="h-10"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="gender">Gender</Label>
                <Select
                  value={gender ?? ""}
                  onValueChange={(v) => {
                    setError("");
                    setGender(v as GenderValue);
                  }}
                >
                  <SelectTrigger id="gender" className="h-10 w-full">
                    <SelectValue placeholder="Select gender" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="male">Male</SelectItem>
                    <SelectItem value="female">Female</SelectItem>
                    <SelectItem value="other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="phoneNumber">Phone number</Label>
                <PhoneInput
                  id="phoneNumber"
                  name="phoneNumber"
                  value={phone}
                  onChange={(value) => {
                    setError("");
                    setPhone(value);
                  }}
                  className="h-10"
                  required
                />
              </div>
            </div>

            <section className={centeredCard ? undefined : "border-t border-border/60 pt-4"}>
              <div className="mb-4">
                <SectionTitle className={sectionTitleClass}>Home address</SectionTitle>
                <SectionDescription className={descriptionClass ?? "mt-1"}>
                  Select your region, province, city or municipality, and
                  barangay.
                </SectionDescription>
              </div>

              <AddressFields
                value={value}
                onChange={handleAddressChange}
                idPrefix="edit-profile-address"
              />
            </section>

            {error ? (
              <p role="alert" className="text-base font-medium text-destructive leading-relaxed">{error}</p>
            ) : null}

            <div className={centeredCard ? "flex flex-wrap items-center justify-end gap-2" : "flex flex-wrap items-center justify-end gap-2 border-t border-border/60 pt-4"}>
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push(redirectTo)}
                disabled={isSaving}
              >
                Cancel
              </Button>
              <Button type="submit" loading={isSaving}>
                Save changes
              </Button>
            </div>
          </form>
        </SectionContent>
      </Surface>
    </PageSurface>
  );
}
