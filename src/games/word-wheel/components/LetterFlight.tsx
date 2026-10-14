import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { fonts } from '../../../theme/tokens';
import { flightPose, FLIGHT_MS, FLIGHT_STAGGER_MS, type Rect } from '../flight';

/** Window-coordinate rects, one per letter, in letter order. */
export interface FlightRequest {
  letters: string[];
  from: Rect[];
  to: Rect[];
}

export interface LetterFlightHandle {
  launch: (request: FlightRequest) => void;
}

interface Flight extends FlightRequest {
  id: number;
}

interface FlyingLetterProps {
  letter: string;
  index: number;
  from: Rect;
  to: Rect;
  accent: string;
  onLanded?: () => void;
}

function FlyingLetter({ letter, index, from, to, accent, onLanded }: FlyingLetterProps) {
  const progress = useSharedValue(0);
  // Started once on mount: a flight never changes course.
  useEffect(() => {
    progress.value = withDelay(
      index * FLIGHT_STAGGER_MS,
      withTiming(1, { duration: FLIGHT_MS, easing: Easing.inOut(Easing.quad) }, (finished) => {
        if (finished && onLanded) runOnJS(onLanded)();
      })
    );
    // Mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const style = useAnimatedStyle(() => {
    const pose = flightPose(from, to, progress.value);
    return {
      left: pose.x - to.width / 2,
      top: pose.y - to.height / 2,
      transform: [{ scale: pose.scale }],
    };
  });

  return (
    <Animated.View
      style={[
        styles.letterTile,
        { width: to.width, height: to.height, borderRadius: to.width * 0.2, backgroundColor: accent },
        style,
      ]}
    >
      <Animated.Text allowFontScaling={false} style={[styles.letter, { fontSize: to.height * 0.6 }]}>
        {letter}
      </Animated.Text>
    </Animated.View>
  );
}

interface Props {
  accent: string;
}

/**
 * Full-screen, touch-transparent layer the found word's letters fly across,
 * from the word pill into their grid cells. It lives at screen level (not
 * inside the grid) so letters can travel between unrelated views without
 * being clipped, and converts the window rects it's given into its own
 * coordinates.
 */
const LetterFlight = forwardRef<LetterFlightHandle, Props>(function LetterFlight({ accent }, ref) {
  const containerRef = useRef<View>(null);
  const [flights, setFlights] = useState<Flight[]>([]);
  const nextId = useRef(0);

  const remove = (id: number) => setFlights((current) => current.filter((flight) => flight.id !== id));

  useImperativeHandle(ref, () => ({
    launch: (request) => {
      const node = containerRef.current;
      if (!node) return;
      // Measured per launch: the layer's window offset can change with
      // safe areas, banners or rotation.
      node.measureInWindow((originX, originY) => {
        const local = (rect: Rect): Rect => ({ ...rect, x: rect.x - originX, y: rect.y - originY });
        nextId.current += 1;
        const id = nextId.current;
        setFlights((current) => [
          ...current,
          { id, letters: request.letters, from: request.from.map(local), to: request.to.map(local) },
        ]);
      });
    },
  }));

  return (
    <View ref={containerRef} style={StyleSheet.absoluteFill} pointerEvents="none">
      {flights.map((flight) =>
        flight.letters.map((letter, index) => (
          <FlyingLetter
            key={`${flight.id}:${index}`}
            letter={letter}
            index={index}
            from={flight.from[index]}
            to={flight.to[index]}
            accent={accent}
            onLanded={index === flight.letters.length - 1 ? () => remove(flight.id) : undefined}
          />
        ))
      )}
    </View>
  );
});

export default LetterFlight;

const styles = StyleSheet.create({
  letterTile: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  letter: {
    fontFamily: fonts.display,
    fontWeight: '800',
    color: '#ffffff',
  },
});
