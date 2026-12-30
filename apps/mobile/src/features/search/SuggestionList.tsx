import React from 'react';
import { Keyboard, Pressable, Text, View } from 'react-native';
import type { MobileTheme } from '../../internal/shared';
import type { SearchSuggestionRow } from './useSearchSuggestions';

export default function SuggestionList({
  theme,
  rows,
  onChoose,
}: {
  theme: MobileTheme;
  rows: SearchSuggestionRow[];
  onChoose: (value: string) => void;
}) {
  if (!rows.length) return null;
  return (
    <View
      style={{
        backgroundColor: theme.colors.surface,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: theme.metrics.radius,
        overflow: 'hidden',
      }}
    >
      {rows.map((row) => (
        <Pressable
          key={row.value}
          accessibilityRole="button"
          onPress={() => { Keyboard.dismiss(); onChoose(row.value); }}
          style={({ pressed }) => ({
            paddingHorizontal: theme.metrics.spacing,
            paddingVertical: 12,
            backgroundColor: pressed ? theme.colors.surfaceAlt : 'transparent',
          })}
        >
          <Text numberOfLines={1} style={{ color: theme.colors.text, fontSize: 15 }}>
            {row.title}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
