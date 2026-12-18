"use client";

import {buildOrderPath} from "@/lib/reference-path";
import {useState, type ReactNode} from "react";
import {useRouter} from "next/navigation";
import {useQueryClient} from "@tanstack/react-query";
import {CalendarClock, CreditCard} from "lucide-react";
import {Button} from "@/components/ui/button";
import {useNotification} from "@/components/ui/alert";
import {CheckoutPoliciesDialog} from "@/features/user-dashboard/cart/components/CheckoutPoliciesDialog";
import {CheckoutNotesField} from "@/features/user-dashboard/cart/components/CheckoutNotesField";
import {CheckoutSection} from "@/features/user-dashboard/cart/components/CheckoutSection";
import {PaymentTypeSelector} from "@/features/user-dashboard/cart/components/PaymentTypeSelector";
import {ReserveOutfitSelector} from "@/features/user-dashboard/cart/components/ReserveOutfitSelector";
import type {
  CheckoutFormState,
  PaymentType,
  UpdateCheckoutField,
} from "@/features/user-dashboard/cart/types/checkout";
import type {IPackageCartItem} from "@/features/user-dashboard/package/types/IPackageCartItem";
import {useAuth} from "@/features/auth/hooks/useAuth";
import {RentCheckoutFields} from "./RentCheckoutFields";
import {placePackageRentService} from "../services/rentService";
import {updateProfileService} from "@/features/profile/services/profileService";
import {removeFromPackageCartService} from "@/features/user-dashboard/package/services/packageCartService";
import {toUserAddress} from "@/features/address/utils/formatAddress";
import type {AddressFormValue} from "@/features/address/types";
import {isSameDayRental, RENTAL_RETURN_WINDOW_DAYS, SAME_DAY_RESERVATION_REASON} from "@/lib/rental";
import {formatReadableDate} from "@/lib/formatters";

type PackageRentCheckoutFormProps = {
  packages: IPackageCartItem[];
  formState: CheckoutFormState;
  paymentType: PaymentType;
  setPaymentType: (type: PaymentType) => void;
  updateField: UpdateCheckoutField;
  summary: ReactNode;
  address: AddressFormValue;
  onAddressChange: (value: AddressFormValue) => void;
};

/**
 * Checkout form for renting the package cart. Submits the whole package cart
 * as one consolidated rent via POST /api/rents/package. The backend flattens
 * all package line items into a single rent with `isPackage: true`.
 */
export function PackageRentCheckoutForm({
  packages,
  formState,
  paymentType,
  setPaymentType,
  updateField,
  summary,
  address,
  onAddressChange,
}: PackageRentCheckoutFormProps) {
  const router = useRouter();
  const client = useQueryClient();
  const {user, setUser} = useAuth();
  const {notify} = useNotification();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isCashReservation = formState.reserveOutfit && formState.reservationPaymentMethod === "cash";
  const isOnlinePayment = paymentType === "online" && !isCashReservation;
  const continueToPayment = !isCashReservation && (isOnlinePayment || formState.reserveOutfit);

  const submitPackageRent = async () => {
    if (!user?._id || packages.length === 0) {
      return;
    }

    if (!formState.eventDate) {
      notify({
        title: "Event date required",
        description: "Please select your event date.",
        variant: "warning",
      });
      return;
    }

    const normalizedAddress = toUserAddress(address);

    if (!normalizedAddress) {
      notify({
        title: "Address incomplete",
        description:
          "Please complete your address (region, city/municipality, and barangay).",
        variant: "warning",
      });
      return;
    }

    setIsSubmitting(true);

    try {
      if (
        JSON.stringify(user?.address ?? null) !==
        JSON.stringify(normalizedAddress)
      ) {
        const updated = await updateProfileService({address: normalizedAddress});
        setUser(updated);
      }

      const {data} = await placePackageRentService({
        packageData: {userId: user._id, packageItems: packages},
        paymentData: {
          method: isOnlinePayment ? formState.onlinePaymentMethod : "cash",
          ...(formState.reserveOutfit
            ? {
                reservation: {
                  requested: true,
                  method: formState.reservationPaymentMethod,
                },
              }
            : {}),
        },
        rentalDays: RENTAL_RETURN_WINDOW_DAYS,
        eventDate: formState.eventDate,
        address: normalizedAddress,
        notes: formState.notes.trim() || undefined,
      });

      // The backend keeps the package cart after a rental, so remove the
      // ordered packages here; failing to clear must not lose the redirect.
      try {
        await Promise.all(
          packages
            .filter((pkg) => Boolean(pkg.packageId))
            .map((pkg) =>
              removeFromPackageCartService({
                userId: user._id!,
                packageId: pkg.packageId!,
              }),
            ),
        );
      } catch (error) {
        console.error("Failed to clear ordered packages:", error);
      }
      client.invalidateQueries({queryKey: ["package"]});
      client.invalidateQueries({queryKey: ["cart"]});

      const orderReferenceID = data?.data?.referenceID;

      if (continueToPayment && orderReferenceID) {
        router.push(
          `/dashboard/payment/status?order_id=${encodeURIComponent(
            orderReferenceID,
          )}`,
        );
        return;
      }

      router.push(buildOrderPath(orderReferenceID) || "/dashboard/orders");
    } catch (error) {
      notify({
        title: "Rental failed",
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        description: (error as any)?.response?.data?.message ?? "Unable to place package rental.",
        variant: "error",
      });
      console.error(error);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <CheckoutSection title="Transaction details">
        <RentCheckoutFields
          formState={formState}
          updateField={updateField}
          address={address}
          onAddressChange={onAddressChange}
        />

        <CheckoutNotesField notes={formState.notes} updateField={updateField} />
      </CheckoutSection>

      <CheckoutSection title="Payment">
        <ReserveOutfitSelector
          disabledReason={isSameDayRental(formState.eventDate) ? SAME_DAY_RESERVATION_REASON : undefined}
          reserveOutfit={formState.reserveOutfit}
          onReserveOutfitChange={(checked) =>
            updateField("reserveOutfit", checked)
          }
          reservationPaymentMethod={formState.reservationPaymentMethod}
          onReservationPaymentMethodChange={(method) =>
            updateField("reservationPaymentMethod", method)
          }
        />

        <PaymentTypeSelector
          cashOnly={isCashReservation}
          isBalancePayment={formState.reserveOutfit}
          paymentType={paymentType}
          onPaymentTypeChange={setPaymentType}
          onlinePaymentMethod={formState.onlinePaymentMethod}
          onOnlinePaymentMethodChange={(method) =>
            updateField("onlinePaymentMethod", method)
          }
        />
      </CheckoutSection>

      {summary}

      <div className="flex justify-end">
        <CheckoutPoliciesDialog
          isRental
          action={submitPackageRent}
          title="Place this package rental?"
          description={`This will create one rental covering ${packages.length} package${packages.length === 1 ? "" : "s"}${formState.eventDate ? ` with an event date of ${formatReadableDate(formState.eventDate)}` : ""}.`}
          actionLabel={
            continueToPayment ? "Continue to payment" : "Place Package Rental"
          }
        >
          <Button type="button" size="lg" loading={isSubmitting} disabled={!formState.eventDate}>
            {continueToPayment ? (
              <CreditCard className="size-4" />
            ) : (
              <CalendarClock className="size-4" />
            )}
            {continueToPayment
                ? "Continue to payment"
                : "Place Package Rental"}
          </Button>
        </CheckoutPoliciesDialog>
      </div>
    </>
  );
}
