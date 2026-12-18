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
import {RentCheckoutFields} from "./RentCheckoutFields";
import {useAuth} from "@/features/auth/hooks/useAuth";
import {placeRentService} from "../services/rentService";
import {updateProfileService} from "@/features/profile/services/profileService";
import {removeFromCartService} from "@/features/user-dashboard/cart/services/cartService";
import {toUserAddress} from "@/features/address/utils/formatAddress";
import type {AddressFormValue} from "@/features/address/types";
import {isSameDayRental, RENTAL_RETURN_WINDOW_DAYS, SAME_DAY_RESERVATION_REASON} from "@/lib/rental";
import {formatReadableDate} from "@/lib/formatters";
import type {Snapshot} from "../../cart/types/ISnapshot";

type RentCheckoutFormProps = {
  checkoutItems: Snapshot[];
  formState: CheckoutFormState;
  paymentType: PaymentType;
  setPaymentType: (type: PaymentType) => void;
  updateField: UpdateCheckoutField;
  summary: ReactNode;
  address: AddressFormValue;
  onAddressChange: (value: AddressFormValue) => void;
  disabled?: boolean;
};

export function RentCheckoutForm({
  checkoutItems,
  formState,
  paymentType,
  setPaymentType,
  updateField,
  summary,
  address,
  onAddressChange,
  disabled = false,
}: RentCheckoutFormProps) {
  const router = useRouter();
  const client = useQueryClient();
  const {user, setUser} = useAuth();
  const {notify} = useNotification();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isCashReservation = formState.reserveOutfit && formState.reservationPaymentMethod === "cash";
  const isOnlinePayment = paymentType === "online" && !isCashReservation;
  const continueToPayment = !isCashReservation && (isOnlinePayment || formState.reserveOutfit);

  const handlePlaceRent = async () => {
    if (checkoutItems.length === 0 || disabled) {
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

      const {data} = await placeRentService(
        {
          userID: user?._id || "",
          items: checkoutItems,
          type: "rent",
          totalAmount: checkoutItems.reduce((sum, item) => {
            return sum + (Number(item.price) || 0) * (item.quantity || 1);
          }, 0),
          status: "pending",
          rentalDays: RENTAL_RETURN_WINDOW_DAYS,
          eventDate: formState.eventDate,
          address: normalizedAddress,
          notes: formState.notes.trim() || undefined,
        },
        {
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
      );

      // The backend keeps the cart after a rental, so remove the ordered
      // items here; failing to clear must not lose the redirect below.
      try {
        await Promise.all(
          checkoutItems.map((item) =>
            removeFromCartService({
              userId: user?._id || "",
              variantId: item.variantId,
              size: item.size,
            }),
          ),
        );
      } catch (error) {
        console.error("Failed to clear checked-out cart items:", error);
      }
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
        description: (error as any)?.response?.data?.message ?? "Unable to place rent.",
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
          action={handlePlaceRent}
          title="Place this rental?"
          description={`This will create a rental order ${formState.eventDate ? ` with an event date of ${formatReadableDate(formState.eventDate)}` : ""} for ₱${checkoutItems.reduce((sum, item) => {
            return sum + (Number(item.price) || 0) * (item.quantity || 1);
          }, 0)}.`}
          actionLabel={
            continueToPayment ? "Continue to payment" : "Place Rental"
          }
        >
          <Button
            type="button"
            size="lg"
            loading={isSubmitting} disabled={disabled || !formState.eventDate}
            title={disabled ? "Package checkout is coming soon" : undefined}
          >
            {continueToPayment ? (
              <CreditCard className="size-4" />
            ) : (
              <CalendarClock className="size-4" />
            )}
            {continueToPayment
                ? "Continue to payment"
                : "Place Rental"}
          </Button>
        </CheckoutPoliciesDialog>
      </div>
    </>
  );
}
